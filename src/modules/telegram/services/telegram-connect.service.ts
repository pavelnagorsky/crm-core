import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, TelegramLink, User } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AccessService } from '../../access/services/access.service.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TelegramConnectedNotification } from '../../notifications/messages/telegram-connected.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserService } from '../../user/services/user.service.js';
import { REPLACED_NOTICE_TTL_MS } from '../constants/telegram-card-queue.constants.js';
import { LINK_TOKEN_TTL_MS } from '../constants/telegram.constants.js';
import { TelegramConnectStatus } from '../enums/telegram-connect-status.enum.js';
import { TelegramConnectResult } from '../interfaces/telegram-connect-result.interface.js';
import { TelegramContact } from '../interfaces/telegram-contact.interface.js';
import { TelegramLinkUrl } from '../interfaces/telegram-link-url.interface.js';
import { isLinkLive } from '../rules/is-link-live.js';
import { contactColumns } from '../utils/contact-columns.js';
import { hashLinkToken, newLinkToken } from '../utils/link-token.js';
import { fullAccount, shortAccount } from '../utils/telegram-account.js';
import { TelegramCabinetLinks } from './telegram-cabinet-links.service.js';
import { TelegramCardQueueService } from './telegram-card-queue.service.js';
import { TelegramSettings } from './telegram-settings.service.js';

const LINK_LOCK = 'telegram-link';
const EXPIRED: TelegramConnectResult = {
  status: TelegramConnectStatus.EXPIRED,
  link: null,
};

/** Connecting: a one-time link from the cabinet, used in Telegram. One Telegram per person and one person per Telegram. */
@Injectable()
export class TelegramConnectService {
  private readonly logger = new Logger(TelegramConnectService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly settings: TelegramSettings,
    private readonly users: UserService,
    private readonly access: AccessService,
    private readonly notifications: NotificationsService,
    private readonly pages: TelegramCabinetLinks,
    private readonly queue: TelegramCardQueueService,
  ) {}

  async issueUrl(
    user: TokenPayloadDto,
    now = new Date(),
  ): Promise<TelegramLinkUrl> {
    const { config } = this.settings;
    if (!config) throw new NotFoundException();
    const { token, expiresAt } = await this.issue(user.sub, now);
    return {
      url: `https://t.me/${config.botUsername}?start=${token}`,
      expiresAt,
    };
  }

  /** The person came to the bot by another one-time link of theirs, so this one is not needed. */
  async connectNow(
    userId: string,
    contact: TelegramContact,
    now = new Date(),
  ): Promise<TelegramConnectResult> {
    const { token } = await this.issue(userId, now);
    return this.connect(token, contact, now);
  }

  async connect(
    token: string,
    contact: TelegramContact,
    now = new Date(),
  ): Promise<TelegramConnectResult> {
    const tokenHash = hashLinkToken(token);
    // Names the person to lock; everything that decides is read again under the lock.
    const known = await this.db.telegramLinkToken.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });
    if (!known) return EXPIRED;
    const access = await this.access.userAccess(known.userId);
    const page = this.pages.notifications(
      access?.locationMemberships[0]?.locationId,
    );
    const result = await withTransactionRetry('telegram.connect', () =>
      this.db.$transaction((tx) =>
        this.connectIn(tx, known.userId, tokenHash, contact, page, now),
      ),
    );
    if (result.link)
      this.logger.log(
        `telegram connected: userId=${known.userId} linkId=${result.link.id}`,
      );
    return result;
  }

  async deleteExpiredTokens(now = new Date()): Promise<number> {
    // A used one stays until its time ends: the same link pressed again answers «Готово».
    const { count } = await this.db.telegramLinkToken.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    return count;
  }

  private async issue(
    userId: string,
    now: Date,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = newLinkToken();
    const expiresAt = new Date(now.getTime() + LINK_TOKEN_TTL_MS);
    await this.db.telegramLinkToken.create({
      data: { userId, tokenHash: hashLinkToken(token), expiresAt },
    });
    return { token, expiresAt };
  }

  private async connectIn(
    tx: Prisma.TransactionClient,
    userId: string,
    tokenHash: string,
    contact: TelegramContact,
    page: string,
    now: Date,
  ): Promise<TelegramConnectResult> {
    const { telegramUserId } = contact;
    // The person first, then the Telegram: every writer of a new link takes one of each in this order.
    await AdvisoryLock.xact(tx, LINK_LOCK, 'user', userId);
    await AdvisoryLock.xact(
      tx,
      LINK_LOCK,
      'telegram',
      telegramUserId.toString(),
    );

    const token = await tx.telegramLinkToken.findUnique({
      where: { tokenHash },
    });
    if (!token) return EXPIRED;
    const user = await this.users.findById(userId, tx);
    // A link made before a password reset dies with the sessions, as the session that asked for it did.
    const issuedAt = new Date(token.expiresAt.getTime() - LINK_TOKEN_TTL_MS);
    if (!isLinkLive(issuedAt, personOf(user))) return EXPIRED;

    const own = await tx.telegramLink.findUnique({ where: { userId } });
    const ownLive = !!own && isLinkLive(own.connectedAt, personOf(user));
    const same = own?.telegramUserId === telegramUserId;
    if (token.usedAt)
      return ownLive && same && token.usedBy === telegramUserId
        ? { status: TelegramConnectStatus.CONNECTED, link: own }
        : EXPIRED;
    if (token.expiresAt <= now) return EXPIRED;

    if (!same) {
      const other = await tx.telegramLink.findUnique({
        where: { telegramUserId },
      });
      if (other) {
        const holder = await this.users.findById(other.userId, tx);
        // The link stays unused: the person may open it in another Telegram.
        if (isLinkLive(other.connectedAt, personOf(holder)))
          return { status: TelegramConnectStatus.TAKEN, link: null };
        await tx.telegramLink.deleteMany({ where: { id: other.id } });
      }
    }

    await tx.telegramLinkToken.update({
      where: { id: token.id },
      data: { usedAt: now, usedBy: telegramUserId },
    });
    if (ownLive && same)
      return { status: TelegramConnectStatus.CONNECTED, link: own };
    if (own) await tx.telegramLink.deleteMany({ where: { id: own.id } });
    const link = await tx.telegramLink.create({
      data: {
        userId,
        telegramUserId,
        ...contactColumns(contact),
        // Not now: a password reset that runs at this moment is later than the link, so it stops the connection too.
        connectedAt: issuedAt,
      },
    });
    if (ownLive) await this.tellPreviousChat(own, link, page, now, tx);
    if (user.email)
      await this.notifications.enqueue(
        new TelegramConnectedNotification(user.email, fullAccount(link), page),
        tx,
      );
    return { status: TelegramConnectStatus.CONNECTED, link };
  }

  private tellPreviousChat(
    previous: TelegramLink,
    link: TelegramLink,
    url: string,
    now: Date,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    return this.queue.send(
      [
        {
          data: {
            replaced: {
              chatId: Number(previous.chatId),
              account: shortAccount(link),
              url,
              until: new Date(
                now.getTime() + REPLACED_NOTICE_TTL_MS,
              ).toISOString(),
            },
          },
        },
      ],
      tx,
    );
  }
}

function personOf(user: User) {
  return {
    sessionsRevokedAt: user.sessionsRevokedAt?.getTime() ?? null,
  };
}

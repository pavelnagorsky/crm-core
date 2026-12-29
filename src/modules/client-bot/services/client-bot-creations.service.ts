import { Injectable, NotFoundException } from '@nestjs/common';
import { ClientBotCreation } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AccessService } from '../../access/services/access.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { TelegramConnectStatus } from '../../telegram/enums/telegram-connect-status.enum.js';
import { TelegramContact } from '../../telegram/interfaces/telegram-contact.interface.js';
import { isLinkLive } from '../../telegram/rules/is-link-live.js';
import { TelegramConnectService } from '../../telegram/services/telegram-connect.service.js';
import { TelegramLinksService } from '../../telegram/services/telegram-links.service.js';
import {
  hashLinkToken,
  newLinkToken,
} from '../../telegram/utils/link-token.js';
import {
  CREATION_PREFIX,
  CREATION_TTL_MS,
} from '../constants/client-bot.constants.js';
import { ClientBotCreationStatus } from '../enums/client-bot-creation-status.enum.js';
import { ClientBotCreationOpened } from '../interfaces/client-bot-creation-opened.interface.js';
import { suggestBotUsername } from '../rules/suggest-bot-username.js';
import { ClientBotConfig } from './client-bot-config.service.js';

const refused = (status: ClientBotCreationStatus): ClientBotCreationOpened => ({
  status,
  brandName: null,
  name: null,
  username: null,
});

/**
 * The way from the cabinet to a new bot. Telegram tells only who created a bot, so the link remembers the business and
 * the person; the person opens it in the team bot and creates the bot there.
 */
@Injectable()
export class ClientBotCreations {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: ClientBotConfig,
    private readonly access: AccessService,
    private readonly brands: BrandService,
    private readonly people: TelegramLinksService,
    private readonly connecting: TelegramConnectService,
  ) {}

  /** The last link of a person is the one that works. */
  async start(
    brandId: string,
    userId: string,
    now = new Date(),
  ): Promise<{ url: string; expiresAt: Date }> {
    if (!this.config.values) throw new NotFoundException();
    const token = newLinkToken();
    const expiresAt = new Date(now.getTime() + CREATION_TTL_MS);
    await this.db.$transaction([
      this.db.clientBotCreation.deleteMany({
        where: { userId, usedAt: null },
      }),
      this.db.clientBotCreation.create({
        data: { brandId, userId, tokenHash: hashLinkToken(token), expiresAt },
      }),
    ]);
    const { managerUsername } = this.config.values;
    return {
      url: `https://t.me/${managerUsername}?start=${CREATION_PREFIX}${token}`,
      expiresAt,
    };
  }

  /** The link opened in the team bot. It is as good as the link that connects a Telegram, so it connects one too. */
  async open(
    token: string,
    contact: TelegramContact,
    now = new Date(),
  ): Promise<ClientBotCreationOpened> {
    if (!this.config.enabled) throw new NotFoundException();
    const creation = await this.db.clientBotCreation.findUnique({
      where: { tokenHash: hashLinkToken(token) },
    });
    if (!creation || creation.usedAt || creation.expiresAt <= now)
      return refused(ClientBotCreationStatus.EXPIRED);
    if (!(await this.isAllowed(creation)))
      return refused(ClientBotCreationStatus.EXPIRED);
    if (!(await this.isTheirs(creation.userId, contact)))
      return refused(ClientBotCreationStatus.OTHER_PERSON);
    await this.db.clientBotCreation.update({
      where: { id: creation.id },
      data: { telegramUserId: contact.telegramUserId },
    });
    const { name } = await this.brands.findById(creation.brandId);
    return {
      status: ClientBotCreationStatus.READY,
      brandName: name,
      name,
      username: suggestBotUsername(name),
    };
  }

  /** For which business this person is creating a bot now. */
  async findOpened(
    telegramUserId: bigint,
    now = new Date(),
  ): Promise<ClientBotCreation | null> {
    const creation = await this.db.clientBotCreation.findFirst({
      where: { telegramUserId, usedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
    return creation && (await this.isAllowed(creation)) ? creation : null;
  }

  /** False: another update has used it. */
  async use(id: string, now = new Date()): Promise<boolean> {
    requireTransaction();
    const { count } = await this.db.clientBotCreation.updateMany({
      where: { id, usedAt: null },
      data: { usedAt: now },
    });
    return count > 0;
  }

  async deleteExpired(now = new Date()): Promise<number> {
    const { count } = await this.db.clientBotCreation.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    return count;
  }

  /** Still an owner, and the sessions were not revoked after the link was made. */
  private async isAllowed({
    userId,
    brandId,
    createdAt,
  }: ClientBotCreation): Promise<boolean> {
    const [owners, access] = await Promise.all([
      this.access.findOwnerIdsByBrands([brandId]),
      this.access.userAccess(userId),
    ]);
    return (
      (owners.get(brandId)?.includes(userId) ?? false) &&
      isLinkLive(createdAt, access)
    );
  }

  private async isTheirs(
    userId: string,
    contact: TelegramContact,
  ): Promise<boolean> {
    const link = await this.people.findByUser(userId);
    if (link) return link.telegramUserId === contact.telegramUserId;
    const { status } = await this.connecting.connectNow(userId, contact);
    return status === TelegramConnectStatus.CONNECTED;
  }
}

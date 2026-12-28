import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ClientBot, ClientBotStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { TelegramCabinetLinks } from '../../telegram/services/telegram-cabinet-links.service.js';
import { UserService } from '../../user/services/user.service.js';
import {
  CHANGE_TIMEOUT,
  FAREWELL_BATCH,
  MAILING_PER_SECOND,
} from '../constants/client-bot.constants.js';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import { ClientBotRegisteredStatus } from '../enums/client-bot-registered-status.enum.js';
import { ManagedTokenStatus } from '../enums/managed-token-status.enum.js';
import {
  ClientBotActivated,
  ClientBotCreated,
  ClientBotPaused,
  ClientBotRetired,
  ClientBotTokenRotated,
} from '../events/client-bot.events.js';
import { ClientBotManaged } from '../interfaces/client-bot-managed.interface.js';
import { ClientBotRegistered } from '../interfaces/client-bot-registered.interface.js';
import { OPENED_WHERE } from '../rules/client-bot-state.js';
import { ClientBotCreations } from './client-bot-creations.service.js';
import { ClientBotHealth } from './client-bot-health.service.js';
import { ClientBotMessages } from './client-bot-messages.service.js';
import { ClientBotRegistry } from './client-bot-registry.service.js';
import { ClientBotSetupJobs } from './client-bot-setup-jobs.service.js';
import { ClientBotTokens } from './client-bot-tokens.service.js';
import { ManagedTokensClient } from './managed-tokens.client.js';

/** The last words need time to go before the webhook is taken away. */
const TEARDOWN_PAUSE_MS = 10 * 60_000;

/**
 * Life of a bot: TESTING - only the team talks to it, ACTIVE, PAUSED, REPLACED for good. A brand has at most one working
 * bot and one being tested; the working one goes on until the new one is opened to clients.
 */
@Injectable()
export class ClientBots {
  private readonly logger = new Logger(ClientBots.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly creations: ClientBotCreations,
    private readonly registry: ClientBotRegistry,
    private readonly tokens: ClientBotTokens,
    private readonly managed: ManagedTokensClient,
    private readonly health: ClientBotHealth,
    private readonly messages: ClientBotMessages,
    private readonly setup: ClientBotSetupJobs,
    private readonly brands: BrandService,
    private readonly users: UserService,
    private readonly pages: TelegramCabinetLinks,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** Every bot that is not replaced. */
  live(brandId: string): Promise<ClientBot[]> {
    return this.db.clientBot.findMany({
      where: { brandId, status: { not: ClientBotStatus.REPLACED } },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** The one opened to clients, paused and broken too; null: none. */
  opened(brandId: string): Promise<ClientBot | null> {
    return this.db.clientBot.findFirst({
      where: { brandId, ...OPENED_WHERE },
    });
  }

  /** `managed_bot`: a new bot, or a new token of a known one. Telegram may tell it twice. */
  async register(managed: ClientBotManaged): Promise<ClientBotRegistered> {
    const { telegramBotId, username, token, ownerTelegramUserId } = managed;
    const known = await this.db.clientBot.findUnique({
      where: { telegramBotId },
    });
    if (known) {
      await this.health.saveToken(known.id, token, { username });
      return this.registered(ClientBotRegisteredStatus.UPDATED, known.brandId);
    }
    const creation = await this.creations.findOpened(ownerTelegramUserId);
    if (!creation)
      return {
        status: ClientBotRegisteredStatus.UNKNOWN,
        brandName: null,
        url: null,
      };
    const { brandId, userId } = creation;
    const id = randomUUID();
    const actor = await this.creatorOf(userId);
    const isCreated = await this.locked(brandId, async (tx) => {
      if (!(await this.creations.use(creation.id, tx))) return false;
      const previous = await tx.clientBot.findFirst({
        where: { brandId, status: ClientBotStatus.TESTING },
      });
      if (previous) await this.retire(previous, null, tx);
      await tx.clientBot.create({
        data: {
          id,
          brandId,
          telegramBotId,
          username,
          tokenCipher: this.tokens.seal(token, id),
          ownerUserId: userId,
        },
      });
      await this.publish(
        tx,
        ClientBotCreated,
        AuditEvent.CLIENT_BOT_CREATED,
        {
          id,
          brandId,
          username,
        },
        actor,
        AuditActionType.CREATE,
      );
      await this.setup.send({ botId: id, task: 'setup' }, tx);
      return true;
    });
    // Telegram told twice, and the first call has just created it.
    if (!isCreated && (await this.isKnown(telegramBotId)))
      return this.registered(ClientBotRegisteredStatus.CREATED, brandId);
    if (!isCreated)
      return {
        status: ClientBotRegisteredStatus.UNKNOWN,
        brandName: null,
        url: null,
      };
    this.logger.log(`client bot created: botId=${id} brandId=${brandId}`);
    return this.registered(ClientBotRegisteredStatus.CREATED, brandId);
  }

  private async isKnown(telegramBotId: bigint): Promise<boolean> {
    return (await this.db.clientBot.count({ where: { telegramBotId } })) > 0;
  }

  /** «Включить для клиентов»: the tested bot, or the paused one. The previous working bot is replaced. */
  async activate(brandId: string, actor: AuditActor): Promise<void> {
    const missing = await this.registry.openings.missing(brandId);
    if (missing.length)
      throw new AppException(
        ErrorCode.CLIENT_BOT_NOT_READY,
        HttpStatus.CONFLICT,
        { missing },
      );
    await this.locked(brandId, async (tx) => {
      const bots = await tx.clientBot.findMany({
        where: { brandId, status: { not: ClientBotStatus.REPLACED } },
      });
      const next =
        bots.find(({ status }) => status === ClientBotStatus.TESTING) ??
        bots.find(({ status }) => status === ClientBotStatus.PAUSED);
      if (!next) {
        if (bots.length) return;
        throw new AppException(
          ErrorCode.CLIENT_BOT_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      }
      if (next.brokenAt)
        throw new AppException(
          ErrorCode.CLIENT_BOT_BROKEN,
          HttpStatus.CONFLICT,
        );
      const working = bots.find(
        (bot) => bot.id !== next.id && bot.status !== ClientBotStatus.TESTING,
      );
      // A new bot is no way round the stop of the previous one.
      if (next.stoppedAt || working?.stoppedAt)
        throw new AppException(
          ErrorCode.CLIENT_BOT_STOPPED,
          HttpStatus.CONFLICT,
        );
      if (working) await this.retire(working, ClientBotMessageKind.MOVED, tx);
      await tx.clientBot.update({
        where: { id: next.id },
        data: {
          status: ClientBotStatus.ACTIVE,
          activatedAt: next.activatedAt ?? new Date(),
        },
      });
      await this.publish(
        tx,
        ClientBotActivated,
        AuditEvent.CLIENT_BOT_ACTIVATED,
        next,
        actor,
      );
    });
  }

  /** «Отключить»: the news of the salon goes by SMS, the bot says it does not work. */
  async pause(brandId: string, actor: AuditActor): Promise<void> {
    await this.locked(brandId, async (tx) => {
      const bot = await tx.clientBot.findFirst({
        where: { brandId, status: ClientBotStatus.ACTIVE },
      });
      if (!bot) return;
      await tx.clientBot.update({
        where: { id: bot.id },
        data: { status: ClientBotStatus.PAUSED },
      });
      await this.publish(
        tx,
        ClientBotPaused,
        AuditEvent.CLIENT_BOT_PAUSED,
        bot,
        actor,
      );
    });
  }

  /** «Подключить снова»: the current token from Telegram and the setup again. */
  async reconnect(brandId: string, botId: string): Promise<void> {
    const bot = await this.owned(brandId, botId);
    const answer = await this.managed.current(bot.telegramBotId);
    await this.health.saveToken(bot.id, this.tokenOf(answer));
  }

  /** «Выпустить новый ключ»: the old one stops working at once. */
  async rotateToken(
    brandId: string,
    botId: string,
    actor: AuditActor,
  ): Promise<void> {
    const bot = await this.owned(brandId, botId);
    const token = this.tokenOf(await this.managed.replace(bot.telegramBotId));
    await this.db.$transaction(async (tx) => {
      await this.health.saveToken(bot.id, token, {}, tx);
      await this.publish(
        tx,
        ClientBotTokenRotated,
        AuditEvent.CLIENT_BOT_TOKEN_ROTATED,
        bot,
        actor,
      );
    });
  }

  /** The creator has left the business and nobody made another bot. */
  async retireLost(botId: string): Promise<void> {
    const { brandId } = await this.db.clientBot.findUniqueOrThrow({
      where: { id: botId },
      select: { brandId: true },
    });
    await this.locked(brandId, async (tx) => {
      const bot = await tx.clientBot.findUnique({ where: { id: botId } });
      if (!bot?.ownerLostAt || bot.status === ClientBotStatus.REPLACED) return;
      const farewell =
        bot.status === ClientBotStatus.TESTING
          ? null
          : ClientBotMessageKind.FAREWELL;
      await this.retire(bot, farewell, tx);
    });
    this.logger.log(`client bot without its owner is retired: botId=${botId}`);
  }

  /** With last words to everyone who has not blocked it, slowly enough for Telegram. */
  private async retire(
    bot: ClientBot,
    lastWords: ClientBotMessageKind | null,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<void> {
    await tx.clientBot.update({
      where: { id: bot.id },
      data: { status: ClientBotStatus.REPLACED, replacedAt: now },
    });
    await this.publisher.publish(tx, ClientBotRetired, {
      brandId: bot.brandId,
      actor: SYSTEM_ACTOR,
      subject: { type: AuditEntity.CLIENT_BOT, id: bot.id },
      data: { botId: bot.id },
    });
    const chats = lastWords
      ? await tx.clientBotChat.findMany({
          where: { botId: bot.id, blockedAt: null },
          select: { id: true },
          orderBy: { lastMessageAt: 'desc' },
        })
      : [];
    const at = (index: number) =>
      new Date(now.getTime() + Math.floor(index / MAILING_PER_SECOND) * 1000);
    if (lastWords)
      for (let start = 0; start < chats.length; start += FAREWELL_BATCH)
        await this.messages.queueMany(
          chats.slice(start, start + FAREWELL_BATCH).map(({ id }, index) => ({
            chatId: id,
            kind: lastWords,
            dedupeKey: `${id}:${lastWords}`,
            silent: true,
            sendAt: at(start + index),
          })),
          tx,
          now,
        );
    await this.setup.send(
      { botId: bot.id, task: 'teardown' },
      tx,
      new Date(at(chats.length).getTime() + TEARDOWN_PAUSE_MS),
    );
  }

  private async owned(brandId: string, botId: string): Promise<ClientBot> {
    const bot = await this.db.clientBot.findFirst({
      where: { id: botId, brandId, status: { not: ClientBotStatus.REPLACED } },
    });
    if (!bot)
      throw new AppException(
        ErrorCode.CLIENT_BOT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return bot;
  }

  private tokenOf(
    answer: Awaited<ReturnType<ManagedTokensClient['current']>>,
  ): string {
    if (answer.status === ManagedTokenStatus.OK) return answer.token;
    throw answer.status === ManagedTokenStatus.GONE
      ? new AppException(ErrorCode.CLIENT_BOT_GONE, HttpStatus.CONFLICT)
      : new AppException(
          ErrorCode.TELEGRAM_UNAVAILABLE,
          HttpStatus.BAD_GATEWAY,
        );
  }

  private locked<T>(
    brandId: string,
    run: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withTransactionRetry('client-bot.change', () =>
      this.db.$transaction(async (tx) => {
        await AdvisoryLock.xact(tx, 'client-bot', brandId);
        return run(tx);
      }, CHANGE_TIMEOUT),
    );
  }

  private async publish(
    tx: Prisma.TransactionClient,
    type: DomainEventType<{ botId: string }>,
    eventType: AuditEvent,
    bot: Pick<ClientBot, 'id' | 'brandId' | 'username'>,
    actor: AuditActor,
    actionType = AuditActionType.ACTION,
  ): Promise<void> {
    await this.publisher.publish(tx, type, {
      brandId: bot.brandId,
      actor,
      subject: { type: AuditEntity.CLIENT_BOT, id: bot.id },
      data: { botId: bot.id },
      audit: {
        entityType: AuditEntity.CLIENT_BOT,
        entityId: bot.id,
        eventType,
        actionType,
        payload: { username: bot.username },
      },
    });
  }

  private async creatorOf(userId: string): Promise<AuditActor> {
    const { firstName, lastName } = await this.users.findById(userId);
    return {
      id: userId,
      name: [firstName, lastName].filter(Boolean).join(' ') || 'Пользователь',
      role: AuditActorRole.OWNER,
    };
  }

  private async registered(
    status: ClientBotRegisteredStatus,
    brandId: string,
  ): Promise<ClientBotRegistered> {
    return {
      status,
      brandName: await this.brands.findName(brandId),
      url: this.pages.clientBot(brandId),
    };
  }
}

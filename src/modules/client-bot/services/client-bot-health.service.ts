import { Injectable, Logger } from '@nestjs/common';
import { ClientBot, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { ManagedTokenStatus } from '../enums/managed-token-status.enum.js';
import { ClientBotTroubled } from '../events/client-bot.events.js';
import { ClientBotSetupJobs } from './client-bot-setup-jobs.service.js';
import { ClientBotTokens } from './client-bot-tokens.service.js';
import { ManagedTokensClient } from './managed-tokens.client.js';

/** Whether Telegram still takes the token of a bot, and what to do when it does not. */
@Injectable()
export class ClientBotHealth {
  private readonly logger = new Logger(ClientBotHealth.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: ClientBotTokens,
    private readonly managed: ManagedTokensClient,
    private readonly setup: ClientBotSetupJobs,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /**
   * Telegram refused the token: takes the current one from the bot that manages it. True: the bot works again. False: it
   * is broken. Throws when nobody can tell now, so the work is repeated.
   */
  async renewToken(
    bot: Pick<ClientBot, 'id' | 'telegramBotId' | 'tokenCipher'>,
  ): Promise<boolean> {
    const answer = await this.managed.current(bot.telegramBotId);
    if (answer.status === ManagedTokenStatus.RETRY)
      throw new Error('the token of a client bot is not known now');
    if (
      answer.status !== ManagedTokenStatus.OK ||
      answer.token === this.tokens.open(bot)
    ) {
      // The same token: Telegram does not take the one it has given.
      await this.markBroken(
        bot.id,
        answer.status === ManagedTokenStatus.OK
          ? 'unauthorized'
          : answer.status,
      );
      return false;
    }
    await this.saveToken(bot.id, answer.token);
    return true;
  }

  /** A working token, so the bot is not broken; Telegram needs the webhook again. */
  async saveToken(
    botId: string,
    token: string,
    data: Prisma.ClientBotUpdateInput = {},
    db: Prisma.TransactionClient = this.db,
  ): Promise<void> {
    await db.clientBot.update({
      where: { id: botId },
      data: {
        ...data,
        tokenCipher: this.tokens.seal(token, botId),
        brokenAt: null,
        errorCode: null,
      },
    });
    await this.setup.send(
      { botId, task: 'setup' },
      db === this.db ? undefined : db,
    );
  }

  async markWorking(botIds: string[], now = new Date()): Promise<void> {
    if (!botIds.length) return;
    await this.db.clientBot.updateMany({
      where: { id: { in: botIds } },
      data: { checkedAt: now, brokenAt: null, errorCode: null },
    });
  }

  /** The owner is told once. */
  async markBroken(
    botId: string,
    errorCode: string,
    now = new Date(),
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.clientBot.updateMany({
        where: { id: botId, brokenAt: null, status: { not: 'REPLACED' } },
        data: { brokenAt: now, checkedAt: now, errorCode },
      });
      if (!count) return;
      const { brandId } = await tx.clientBot.findUniqueOrThrow({
        where: { id: botId },
        select: { brandId: true },
      });
      await this.publisher.publish(tx, ClientBotTroubled, {
        brandId,
        actor: SYSTEM_ACTOR,
        subject: { type: AuditEntity.CLIENT_BOT, id: botId },
        data: { botId, trouble: 'BROKEN' },
      });
      this.logger.warn(
        `client bot is broken: botId=${botId} code=${errorCode}`,
      );
    });
  }
}

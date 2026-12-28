import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ClientBot, ClientBotStatus } from '@prisma/client';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { AccessService } from '../../access/services/access.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import {
  CHECK_BATCH,
  LOST_OWNER_DAYS,
} from '../constants/client-bot.constants.js';
import { ClientBotCheckStatus } from '../enums/client-bot-check-status.enum.js';
import { ClientBotTroubled } from '../events/client-bot.events.js';
import { ClientBotAccesses } from '../services/client-bot-accesses.service.js';
import { ClientBotConfig } from '../services/client-bot-config.service.js';
import { ClientBotHealth } from '../services/client-bot-health.service.js';
import { ClientBotProcessClient } from '../services/client-bot-process.client.js';
import { ClientBots } from '../services/client-bots.service.js';

/** Every hour: does Telegram take the tokens, and is the creator of a bot still an owner of its business. */
@Injectable()
export class ClientBotLivenessCron {
  private readonly logger = new Logger(ClientBotLivenessCron.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: ClientBotConfig,
    private readonly bots: ClientBots,
    private readonly accesses: ClientBotAccesses,
    private readonly health: ClientBotHealth,
    private readonly telegram: ClientBotProcessClient,
    private readonly access: AccessService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async run(): Promise<void> {
    if (!this.config.enabled) return;
    const bots = await this.db.clientBot.findMany({
      where: { status: { not: ClientBotStatus.REPLACED } },
    });
    // The bots of one failed call are checked in an hour; the others and the owners go on.
    for (let from = 0; from < bots.length; from += CHECK_BATCH) {
      const batch = bots.slice(from, from + CHECK_BATCH);
      try {
        await this.checkTokens(batch);
      } catch (error) {
        this.logger.warn(
          `client bots are not checked: count=${batch.length} error=${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    await this.checkOwners(bots);
  }

  private async checkTokens(bots: ClientBot[]): Promise<void> {
    const checked = await this.telegram.check(
      bots.map((bot) => this.accesses.of(bot)),
    );
    const thatAre = (status: ClientBotCheckStatus) =>
      bots.filter(({ id }) => checked.get(id) === status);
    await this.health.markWorking(
      thatAre(ClientBotCheckStatus.OK).map(({ id }) => id),
    );
    for (const bot of thatAre(ClientBotCheckStatus.UNAUTHORIZED))
      await this.health.renewToken(bot);
  }

  private async checkOwners(
    bots: ClientBot[],
    now = new Date(),
  ): Promise<void> {
    const owners = await this.access.findOwnerIdsByBrands(
      bots.map(({ brandId }) => brandId),
    );
    const deadline = subDays(now, LOST_OWNER_DAYS);
    for (const bot of bots) {
      const isOwner =
        !!bot.ownerUserId &&
        (owners.get(bot.brandId)?.includes(bot.ownerUserId) ?? false);
      if (isOwner && bot.ownerLostAt)
        await this.db.clientBot.update({
          where: { id: bot.id },
          data: { ownerLostAt: null },
        });
      else if (!isOwner && !bot.ownerLostAt) await this.loseOwner(bot, now);
      else if (bot.ownerLostAt && bot.ownerLostAt < deadline)
        await this.bots.retireLost(bot.id);
    }
  }

  private async loseOwner(bot: ClientBot, now: Date): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.clientBot.updateMany({
        where: { id: bot.id, ownerLostAt: null },
        data: { ownerLostAt: now },
      });
      if (count)
        await this.publisher.publish(tx, ClientBotTroubled, {
          brandId: bot.brandId,
          actor: SYSTEM_ACTOR,
          subject: { type: AuditEntity.CLIENT_BOT, id: bot.id },
          data: { botId: bot.id, trouble: 'OWNER_LOST' },
        });
    });
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { DOMAIN_EVENT_RETENTION_DAYS } from '../constants/domain-events.constants.js';
import { DomainEventDeadLetters } from '../services/domain-event-dead-letters.service.js';

/**
 * Forgets events handed over long ago and the marks of their consumers; every hour hands the
 * events subscribers gave up to them again.
 */
@Injectable()
export class DomainEventsCron {
  private readonly logger = new Logger(DomainEventsCron.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly deadLetters: DomainEventDeadLetters,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  replayDeadLetters(): Promise<number> {
    return this.deadLetters.replayAll();
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOld(now = new Date()): Promise<number> {
    const before = subDays(now, DOMAIN_EVENT_RETENTION_DAYS);
    const { count } = await this.db.domainEvent.deleteMany({
      where: { dispatchedAt: { lt: before } },
    });
    if (count) this.logger.log(`old domain events removed: count=${count}`);
    const { count: marks } = await this.db.domainEventInbox.deleteMany({
      where: { handledAt: { lt: before } },
    });
    if (marks)
      this.logger.log(`old handled event marks removed: count=${marks}`);
    return count;
  }
}

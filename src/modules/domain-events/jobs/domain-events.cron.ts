import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { DOMAIN_EVENT_RETENTION_DAYS } from '../constants/domain-events.constants.js';

/** Forgets events handed over long ago. */
@Injectable()
export class DomainEventsCron {
  private readonly logger = new Logger(DomainEventsCron.name);

  constructor(private readonly db: DatabaseService) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOld(now = new Date()): Promise<number> {
    const { count } = await this.db.domainEvent.deleteMany({
      where: {
        dispatchedAt: { lt: subDays(now, DOMAIN_EVENT_RETENTION_DAYS) },
      },
    });
    if (count) this.logger.log(`old domain events removed: count=${count}`);
    return count;
  }
}

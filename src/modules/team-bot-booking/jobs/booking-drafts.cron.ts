import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { BookingDraftRows } from '../services/booking-draft-rows.service.js';

@Injectable()
export class BookingDraftsCron {
  private readonly logger = new Logger(BookingDraftsCron.name);

  constructor(private readonly rows: BookingDraftRows) {}

  /** Names and numbers of people who never became clients do not stay. */
  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async run(): Promise<void> {
    const count = await this.rows.deleteOld();
    if (count) this.logger.log(`old drafts of the team bot removed: ${count}`);
  }
}

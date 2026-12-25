import { Injectable, Logger } from '@nestjs/common';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { StaffDailyCardsService } from '../services/staff-daily-cards.service.js';

/** Zones differ by a quarter of an hour at least. */
const EVERY_QUARTER = '*/15 * * * *';

/** «Расписание на завтра» at 20:00 and «Итоги дня» at 22:00 of each location. */
@Injectable()
export class StaffDailyCardsCron {
  private readonly logger = new Logger(StaffDailyCardsCron.name);

  constructor(private readonly daily: StaffDailyCardsService) {}

  @ExclusiveCron(EVERY_QUARTER)
  async sendTomorrow(now = new Date()): Promise<void> {
    const count = await this.daily.sendTomorrow(now);
    if (count) this.logger.log(`schedules of tomorrow created: count=${count}`);
  }

  @ExclusiveCron(EVERY_QUARTER)
  async sendDaySummaries(now = new Date()): Promise<void> {
    const count = await this.daily.sendDaySummaries(now);
    if (count) this.logger.log(`day summaries created: count=${count}`);
  }
}

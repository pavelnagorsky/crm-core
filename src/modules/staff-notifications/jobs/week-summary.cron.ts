import { Injectable, Logger } from '@nestjs/common';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { WeekSummaryService } from '../services/week-summary.service.js';

/** «Итоги недели» on Monday at 9:00 of the brand; zones differ by a quarter of an hour at least. */
@Injectable()
export class WeekSummaryCron {
  private readonly logger = new Logger(WeekSummaryCron.name);

  constructor(private readonly summaries: WeekSummaryService) {}

  @ExclusiveCron('*/15 * * * *')
  async run(now = new Date()): Promise<void> {
    const count = await this.summaries.send(now);
    if (count) this.logger.log(`week summaries queued: count=${count}`);
  }
}

import { Injectable } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { GroupWaitlistRetention } from '../services/write/group-waitlist-retention.service.js';
import { GroupSeriesGenerator } from '../services/write/group-series-generator.service.js';

@Injectable()
export class GroupSessionsCron {
  constructor(
    private readonly generator: GroupSeriesGenerator,
    private readonly waitlist: GroupWaitlistRetention,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_2AM)
  extendSeries(): Promise<number> {
    return this.generator.extendAll();
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  deleteOldWaitlists(): Promise<number> {
    return this.waitlist.deleteOld();
  }
}

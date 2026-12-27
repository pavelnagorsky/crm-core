import { Injectable } from '@nestjs/common';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { PlatformActivityRefreshService } from '../services/platform-activity-refresh.service.js';

@Injectable()
export class PlatformActivityCron {
  constructor(private readonly refresh: PlatformActivityRefreshService) {}

  @ExclusiveCron('0 10 * * * *')
  async refreshRecent(): Promise<void> {
    await this.refresh.recent(new Date());
  }

  @ExclusiveCron('0 10 4 * * *')
  async refreshFeatures(): Promise<void> {
    await this.refresh.recentFeatures(new Date());
  }
}

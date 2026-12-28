import { Injectable } from '@nestjs/common';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../notifications/constants/email-admin.constants.js';
import { PLATFORM_ANALYTICS_CACHE } from '../cache/platform-analytics.cache.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';
import { AnalyticsSnapshot } from '../interfaces/analytics-snapshot.interface.js';

/** A tab is counted at most once in ten minutes; its numbers and the lists behind them come from the same count. */
@Injectable()
export class AnalyticsSnapshotsService {
  constructor(private readonly cache: AppCacheService) {}

  get<T extends AnalyticsSnapshot>(
    tab: AnalyticsTab,
    parts: string[],
    now: Date,
    count: () => Promise<T>,
  ): Promise<T> {
    const day = TimeUtils.zonedDateStr(now, DEFAULT_ADMIN_TIMEZONE);
    return this.cache.getOrLoad(
      PLATFORM_ANALYTICS_CACHE,
      { tab, day, parts },
      count,
    ) as Promise<T>;
  }
}

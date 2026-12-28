import { Injectable } from '@nestjs/common';
import { PlatformFeature } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { PlatformActivityFacade } from '../../platform-activity/platform-activity.facade.js';
import { TOP_ACTIVE } from '../constants/analytics.constants.js';
import { AnalyticsMetric as Metric } from '../enums/analytics-metric.enum.js';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';
import { AnalyticsLists } from '../interfaces/analytics-lists.type.js';
import { AnalyticsScope } from '../interfaces/analytics-scope.interface.js';
import { UsageSnapshot } from '../interfaces/usage-snapshot.interface.js';
import {
  byActivity,
  idsOf,
  isWorking,
  listKey,
  livedAt,
} from '../rules/business-lists.js';
import { shareOf } from '../rules/slices.js';
import { AnalyticsScopeService } from './analytics-scope.service.js';
import { AnalyticsSnapshotsService } from './analytics-snapshots.service.js';

/** «Использование»: what the working businesses use. */
@Injectable()
export class AnalyticsUsageService {
  constructor(
    private readonly snapshots: AnalyticsSnapshotsService,
    private readonly scope: AnalyticsScopeService,
    private readonly activity: PlatformActivityFacade,
  ) {}

  snapshot(period: AnalyticsPeriod, now = new Date()): Promise<UsageSnapshot> {
    return this.snapshots.get(AnalyticsTab.USAGE, [period], now, async () =>
      this.count(await this.scope.load(period, now)),
    );
  }

  private async count({
    now,
    range,
    businesses,
    living,
  }: AnalyticsScope): Promise<UsageSnapshot> {
    const { previous } = range;
    const [bookings, used, usedBefore, workedBefore] = await Promise.all([
      this.activity.bookingsByBrand(range.firstDay, range.lastDay),
      this.activity.brandIdsByFeature(range.firstDay, range.lastDay),
      previous &&
        this.activity.brandIdsByFeature(previous.firstDay, previous.lastDay),
      previous &&
        this.activity.workingBrandIds(TimeUtils.addDaysStr(range.firstDay, -1)),
    ]);
    const working = idsOf(byActivity(living.filter(isWorking)));
    const lived = new Set(idsOf(businesses.filter(livedAt(range.from))));
    const before = new Set(workedBefore?.filter((id) => lived.has(id)));
    const lists: AnalyticsLists = {};
    const features = Object.values(PlatformFeature)
      .map((feature) => {
        const users = new Set(used.get(feature));
        const list = working.filter((id) => users.has(id));
        lists[listKey(Metric.FEATURE, feature)] = list;
        return {
          feature,
          current: list.length,
          previous:
            usedBefore &&
            (usedBefore.get(feature) ?? []).filter((id) => before.has(id))
              .length,
          share: shareOf(list.length, working.length),
        };
      })
      .sort((a, b) => b.current - a.current);
    return {
      computedAt: now,
      range,
      lists,
      working: working.length,
      features,
      mostActive: idsOf(byActivity(living))
        .map((brandId) => ({ brandId, bookings: bookings.get(brandId) ?? 0 }))
        .filter((item) => item.bookings > 0)
        .sort((a, b) => b.bookings - a.bookings)
        .slice(0, TOP_ACTIVE),
    };
  }
}

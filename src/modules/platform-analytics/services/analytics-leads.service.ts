import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BillingDirectoryService } from '../../billing/directory/services/billing-directory.service.js';
import { PlatformActivityFacade } from '../../platform-activity/platform-activity.facade.js';
import { LEAD_WINDOW_DAYS } from '../constants/analytics.constants.js';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';
import { AnalyticsSnapshot } from '../interfaces/analytics-snapshot.interface.js';
import { idsOf } from '../rules/business-lists.js';
import { leadLists } from '../rules/lead-lists.js';
import { AnalyticsScopeService } from './analytics-scope.service.js';
import { AnalyticsSnapshotsService } from './analytics-snapshots.service.js';

/** «Где дожать»: whom to call today, whatever the period of the page. */
@Injectable()
export class AnalyticsLeadsService {
  constructor(
    private readonly snapshots: AnalyticsSnapshotsService,
    private readonly scope: AnalyticsScopeService,
    private readonly activity: PlatformActivityFacade,
    private readonly billing: BillingDirectoryService,
  ) {}

  /** The lists by `AnalyticsLeadList`. */
  snapshot(now = new Date()): Promise<AnalyticsSnapshot> {
    return this.snapshots.get(AnalyticsTab.LEADS, [], now, async () => {
      const { range, living } = await this.scope.load(
        AnalyticsPeriod.DAYS_30,
        now,
      );
      const [used, monthlyPayments] = await Promise.all([
        this.activity.brandIdsByFeature(
          TimeUtils.addDaysStr(range.lastDay, 1 - LEAD_WINDOW_DAYS),
          range.lastDay,
        ),
        this.billing.monthlyPaymentCounts(idsOf(living)),
      ]);
      const lists = leadLists(living, used, monthlyPayments);
      return { computedAt: now, range, lists };
    });
  }
}

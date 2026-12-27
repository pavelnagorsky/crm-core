import { Injectable } from '@nestjs/common';
import { BillingDirectoryService } from '../../billing/directory/services/billing-directory.service.js';
import { ReceivedScope } from '../../billing/interfaces/received-scope.interface.js';
import { sumByCurrency } from '../../billing/rules/platform-money.rules.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../notifications/constants/email-admin.constants.js';
import { AI_PLAN, EXPECTED_DAYS } from '../constants/analytics.constants.js';
import { AnalyticsMetric as Metric } from '../enums/analytics-metric.enum.js';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';
import { AnalyticsDays } from '../interfaces/analytics-days.interface.js';
import { AnalyticsLists } from '../interfaces/analytics-lists.type.js';
import { AnalyticsScope } from '../interfaces/analytics-scope.interface.js';
import { MoneySnapshot } from '../interfaces/money-snapshot.interface.js';
import {
  byActivity,
  idsOf,
  isPayingNow,
  listKey,
  livedAt,
} from '../rules/business-lists.js';
import { incomePlans, totalIncome } from '../rules/income-plans.js';
import { lostBusinesses } from '../rules/lost-businesses.js';
import { AnalyticsScopeService } from './analytics-scope.service.js';
import { AnalyticsSnapshotsService } from './analytics-snapshots.service.js';

/** «Деньги»: how much it brings. The formulas are of the billing; currencies never add up. */
@Injectable()
export class AnalyticsMoneyService {
  constructor(
    private readonly snapshots: AnalyticsSnapshotsService,
    private readonly scope: AnalyticsScopeService,
    private readonly billing: BillingDirectoryService,
  ) {}

  snapshot(period: AnalyticsPeriod, now = new Date()): Promise<MoneySnapshot> {
    return this.snapshots.get(AnalyticsTab.MONEY, [period], now, async () =>
      this.count(await this.scope.load(period, now)),
    );
  }

  /** The same for the totals and for the payments behind them. */
  receivedScope(
    { from, to }: Pick<AnalyticsDays, 'from' | 'to'>,
    exceptBrandIds: string[],
    knownAt: Date,
  ): ReceivedScope {
    return {
      from,
      to,
      knownAt,
      exceptBrandIds,
      timezone: DEFAULT_ADMIN_TIMEZONE,
    };
  }

  private async count({
    now,
    range,
    businesses,
    living,
    testBrandIds,
  }: AnalyticsScope): Promise<MoneySnapshot> {
    const { previous } = range;
    const [received, previousReceived, income, expiring, payingBefore] =
      await Promise.all([
        this.billing.receivedByMonth(
          this.receivedScope(range, testBrandIds, now),
        ),
        previous &&
          this.billing.receivedByMonth(
            this.receivedScope(previous, testBrandIds, now),
          ),
        this.billing.income(testBrandIds, now),
        this.billing.expiring(EXPECTED_DAYS, now),
        previous && this.billing.payingBrandIds(range.from),
      ]);
    const livingIds = new Set(idsOf(living));
    const expected = expiring.filter(
      (item) => item.expected && livingIds.has(item.brandId),
    );
    const ranked = byActivity(living);
    /** The businesses in the usual order of the lists. */
    const listOf = (items: readonly { brandId: string }[]) => {
      const ids = new Set(items.map(({ brandId }) => brandId));
      return idsOf(ranked.filter(({ id }) => ids.has(id)));
    };
    const plans = incomePlans(income.plans, income.ai);
    const paying = idsOf(ranked.filter(isPayingNow));
    const lost = lostBusinesses(businesses, range, now);
    const lists: AnalyticsLists = {
      [listKey(Metric.PAYING)]: paying,
      [listKey(Metric.MONTHLY_INCOME)]: listOf([...income.plans, ...income.ai]),
      // The soonest first.
      [listKey(Metric.EXPECTED)]: expected.map(({ brandId }) => brandId),
      [listKey(Metric.LOST)]: lost.map(({ brandId }) => brandId),
    };
    for (const { key } of plans)
      lists[listKey(Metric.PLAN, key)] = listOf(
        key === AI_PLAN
          ? income.ai
          : income.plans.filter(({ planId }) => planId === key),
      );
    const before = new Set(payingBefore);
    return {
      computedAt: now,
      range,
      lists,
      testBrandIds,
      received,
      previousReceived,
      // The same rounding as «Обзор»: the plans, the AI, then together.
      monthlyIncome: sumByCurrency([
        ...totalIncome(income.plans),
        ...totalIncome(income.ai),
      ]),
      expected: sumByCurrency(expected.flatMap((item) => item.expected ?? [])),
      paying: {
        current: paying.length,
        previous:
          previous &&
          businesses.filter(
            (row) => before.has(row.id) && livedAt(range.from)(row),
          ).length,
      },
      businesses: living.length,
      plans,
      lost,
    };
  }
}

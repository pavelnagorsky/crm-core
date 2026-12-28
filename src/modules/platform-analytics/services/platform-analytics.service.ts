import { BadRequestException, Injectable } from '@nestjs/common';
import { BillingDirectoryService } from '../../billing/directory/services/billing-directory.service.js';
import { BrandDirectoryService } from '../../brand/directory/services/brand-directory.service.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { PlatformBusinessRowsService } from '../../platform-businesses/services/platform-business-rows.service.js';
import { PlatformUsersService } from '../../platform-users/services/platform-users.service.js';
import { ANALYTICS_METRICS } from '../constants/analytics-metrics.constants.js';
import { LOST_SHOWN } from '../constants/analytics.constants.js';
import { AnalyticsBucket } from '../enums/analytics-bucket.enum.js';
import { AnalyticsLeadList } from '../enums/analytics-lead-list.enum.js';
import { AnalyticsMetric } from '../enums/analytics-metric.enum.js';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsRowKind } from '../enums/analytics-row-kind.enum.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';
import { AnalyticsMetricSource } from '../interfaces/analytics-metric-source.interface.js';
import { AnalyticsRows } from '../interfaces/analytics-rows.interface.js';
import { AnalyticsSnapshot } from '../interfaces/analytics-snapshot.interface.js';
import { listKey } from '../rules/business-lists.js';
import { peopleFilter } from '../rules/registration-filter.js';
import { AnalyticsClientsService } from './analytics-clients.service.js';
import { AnalyticsGrowthService } from './analytics-growth.service.js';
import { AnalyticsLeadsService } from './analytics-leads.service.js';
import { AnalyticsMoneyService } from './analytics-money.service.js';
import { AnalyticsUsageService } from './analytics-usage.service.js';

/** Puts live rows behind the counted numbers: names, phones and payments are never cached. */
@Injectable()
export class PlatformAnalyticsService {
  constructor(
    private readonly growth: AnalyticsGrowthService,
    private readonly moneyNumbers: AnalyticsMoneyService,
    private readonly clients: AnalyticsClientsService,
    private readonly usageNumbers: AnalyticsUsageService,
    private readonly leadNumbers: AnalyticsLeadsService,
    private readonly businesses: PlatformBusinessRowsService,
    private readonly users: PlatformUsersService,
    private readonly billing: BillingDirectoryService,
    private readonly brands: BrandDirectoryService,
  ) {}

  async money(period: AnalyticsPeriod) {
    const snapshot = await this.moneyNumbers.snapshot(period);
    const shown = snapshot.lost.slice(0, LOST_SHOWN);
    const rows = await this.rowsOf(shown.map(({ brandId }) => brandId));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return {
      snapshot,
      lost: shown.flatMap((fact) => {
        const business = byId.get(fact.brandId);
        return business ? [{ ...fact, business }] : [];
      }),
    };
  }

  async usage(period: AnalyticsPeriod) {
    const [snapshot, leads] = await Promise.all([
      this.usageNumbers.snapshot(period),
      this.leadNumbers.snapshot(),
    ]);
    const rows = await this.rowsOf(
      snapshot.mostActive.map(({ brandId }) => brandId),
    );
    const bookings = new Map(
      snapshot.mostActive.map((item) => [item.brandId, item.bookings]),
    );
    return {
      snapshot,
      leads: leads.lists,
      mostActive: rows.map((business) => ({
        business,
        bookings: bookings.get(business.id)!,
      })),
    };
  }

  async leads(
    list: AnalyticsLeadList,
    page: number,
    pageSize: number,
  ): Promise<{ items: PlatformBusinessRow[]; totalItems: number }> {
    const { lists } = await this.leadNumbers.snapshot();
    return this.pageOf(lists[list], page, pageSize);
  }

  /** The list behind a number, from the count that made the number. */
  async drill(
    metric: AnalyticsMetric,
    bucket: string | undefined,
    period: AnalyticsPeriod,
    page: number,
    pageSize: number,
  ): Promise<AnalyticsRows> {
    const source = ANALYTICS_METRICS[metric];
    if (source.bucket === AnalyticsBucket.REQUIRED && bucket === undefined)
      throw new BadRequestException(`${metric} needs a bucket`);
    if (source.bucket === AnalyticsBucket.NONE) bucket = undefined;
    switch (source.kind) {
      case AnalyticsRowKind.PEOPLE: {
        const { range, people, computedAt } =
          await this.growth.snapshot(period);
        const found = await this.users.search(
          peopleFilter(metric, bucket, range, people, computedAt),
          page,
          pageSize,
        );
        return { kind: AnalyticsRowKind.PEOPLE, ...found };
      }
      case AnalyticsRowKind.PAYMENTS:
        return this.payments(bucket, period, page, pageSize);
      case AnalyticsRowKind.BUSINESSES: {
        const { lists } = await this.snapshotOf(source.tab, period);
        const ids = lists[listKey(metric, bucket)] ?? [];
        return {
          kind: AnalyticsRowKind.BUSINESSES,
          ...(await this.pageOf(ids, page, pageSize)),
        };
      }
    }
  }

  private async payments(
    month: string | undefined,
    period: AnalyticsPeriod,
    page: number,
    pageSize: number,
  ): Promise<AnalyticsRows> {
    const { range, testBrandIds, computedAt } =
      await this.moneyNumbers.snapshot(period);
    const { items, totalItems } = await this.billing.receivedPage(
      this.moneyNumbers.receivedScope(range, testBrandIds, computedAt),
      month,
      { skip: (page - 1) * pageSize, take: pageSize },
    );
    const brands = await this.brands.findMany(
      items.map(({ brandId }) => brandId),
    );
    const names = new Map(brands.map(({ id, name }) => [id, name]));
    return {
      kind: AnalyticsRowKind.PAYMENTS,
      totalItems,
      items: items.map((payment) => ({
        payment,
        brandName: names.get(payment.brandId) ?? null,
      })),
    };
  }

  private snapshotOf(
    tab: AnalyticsMetricSource['tab'],
    period: AnalyticsPeriod,
  ): Promise<AnalyticsSnapshot> {
    switch (tab) {
      case AnalyticsTab.GROWTH:
        return this.growth.snapshot(period);
      case AnalyticsTab.MONEY:
        return this.moneyNumbers.snapshot(period);
      case AnalyticsTab.CLIENTS:
        return this.clients.snapshot(period);
      case AnalyticsTab.USAGE:
        return this.usageNumbers.snapshot(period);
    }
  }

  private async pageOf(ids: string[], page: number, pageSize: number) {
    return {
      items: await this.rowsOf(
        ids.slice((page - 1) * pageSize, page * pageSize),
      ),
      totalItems: ids.length,
    };
  }

  /** In the order of the ids. */
  private async rowsOf(ids: string[]): Promise<PlatformBusinessRow[]> {
    if (!ids.length) return [];
    const rows = await this.businesses.load(ids);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }
}

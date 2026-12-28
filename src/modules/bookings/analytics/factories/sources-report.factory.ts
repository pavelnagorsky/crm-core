import { Injectable } from '@nestjs/common';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { AnalyticsKpiFactory } from '../../../dashboard/factories/analytics-kpi.factory.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { sharePct } from '../../../dashboard/rules/analytics-kpi.js';
import { AnalyticsFunnelStepDto } from '../dto/analytics-funnel-step.dto.js';
import { AnalyticsSourceRowDto } from '../dto/analytics-source-row.dto.js';
import { AnalyticsSourceTileDto } from '../dto/analytics-source-tile.dto.js';
import { AnalyticsSourcesTilesDto } from '../dto/analytics-sources-tiles.dto.js';
import { AnalyticsSourcesDto } from '../dto/analytics-sources.dto.js';
import {
  SourcesPeriodData,
  SourcesReportData,
} from '../interfaces/sources-report-data.interface.js';
import {
  conversionPct,
  funnelSteps,
  periodSelects,
  sourceReportRows,
  untaggedBookings,
} from '../rules/sources-report.js';

const sumViews = (period: SourcesPeriodData) =>
  period.views.reduce((sum, row) => sum + row.views, 0);

/** A share that cannot pass 100%: the parts come from different anchors (booking date and visit date). */
const capped = (part: number, whole: number) =>
  Math.min(sharePct(part, whole), 100);

@Injectable()
export class SourcesReportFactory {
  constructor(
    private readonly buckets: DashboardBucketFactory,
    private readonly kpis: AnalyticsKpiFactory,
  ) {}

  build(data: SourcesReportData): AnalyticsSourcesDto {
    const { range, current, previous } = data;
    return {
      period: this.buckets.periodDto(range),
      previousPeriod: this.buckets.previousPeriodDto(range),
      currency: range.currency,
      tiles: this.tiles(current, previous),
      funnel: this.funnel(data),
      funnelStepsSince: data.funnelStepsSince?.toISOString() ?? null,
      sources: sourceReportRows(current.traffic, current.views).map((row) => ({
        ...row,
      })),
      totals: this.totals(current),
      untaggedBookings: untaggedBookings(current.traffic),
    };
  }

  private totals(period: SourcesPeriodData): AnalyticsSourceRowDto {
    const total = period.traffic.total;
    const views = sumViews(period);
    return {
      source: null,
      views,
      bookings: total.bookings,
      conversionPct: conversionPct(views, total.channelBookings),
      came: total.completedVisits,
      revenue: +total.completedRevenue.toNumber().toFixed(2),
      newClients: total.newClients,
    };
  }

  private funnel({
    range,
    current,
    previous,
    funnelStepsSince: since,
  }: SourcesReportData): AnalyticsFunnelStepDto[] {
    const now = funnelSteps(
      sumViews(current),
      periodSelects(current.views, range.to, since),
      current.online.viaPages,
    );
    const before =
      previous &&
      funnelSteps(
        sumViews(previous),
        periodSelects(previous.views, range.previousTo, since),
        previous.online.viaPages,
      );
    const first = now[0].count ?? 0;
    return now.map((step, index) => ({
      step: step.step,
      count: step.count,
      pctOfFirst: step.count === null ? null : capped(step.count, first),
      previous: before ? before[index].count : null,
    }));
  }

  private tiles(
    current: SourcesPeriodData,
    previous: SourcesPeriodData | undefined,
  ): AnalyticsSourcesTilesDto {
    const kpi = (
      unit: MetricUnit,
      pick: (period: SourcesPeriodData) => number,
    ) =>
      this.kpis.fromPoints({
        unit,
        value: pick(current),
        previous: previous && pick(previous),
        higherIsBetter: true,
        points: [],
        previousPoints: [],
      });
    const tile = (
      unit: MetricUnit,
      pick: (period: SourcesPeriodData) => number,
      pct: number | null,
    ): AnalyticsSourceTileDto => ({ kpi: kpi(unit, pick), pct });
    const { online } = current;
    const views = sumViews(current);
    const revenue = current.revenue.toNumber();
    return {
      views: kpi(MetricUnit.COUNT, sumViews),
      onlineBookings: tile(
        MetricUnit.COUNT,
        (period) => period.online.bookings,
        views > 0 ? capped(online.viaPages.bookings, views) : null,
      ),
      came: tile(
        MetricUnit.COUNT,
        (period) => period.online.came,
        online.bookings > 0 ? capped(online.came, online.bookings) : null,
      ),
      newClients: tile(
        MetricUnit.COUNT,
        (period) => period.online.newClients,
        online.bookings > 0 ? capped(online.newClients, online.bookings) : null,
      ),
      onlineRevenue: tile(
        MetricUnit.CURRENCY,
        (period) => period.online.revenue.toNumber(),
        revenue > 0 ? capped(online.revenue.toNumber(), revenue) : null,
      ),
    };
  }
}

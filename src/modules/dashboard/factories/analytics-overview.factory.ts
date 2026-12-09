import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { AnalyticsBookingsSummaryDto } from '../dto/analytics-bookings-summary.dto.js';
import { AnalyticsKpiPointDto } from '../dto/analytics-kpi-point.dto.js';
import { AnalyticsKpiDto } from '../dto/analytics-kpi.dto.js';
import { AnalyticsOccupancyHeatmapDto } from '../dto/analytics-occupancy-heatmap.dto.js';
import { AnalyticsOverviewKpisDto } from '../dto/analytics-overview-kpis.dto.js';
import { AnalyticsOverviewDto } from '../dto/analytics-overview.dto.js';
import { AnalyticsRevenueKindDto } from '../dto/analytics-revenue-kind.dto.js';
import { MetricUnit } from '../enums/metric-unit.enum.js';
import { AnalyticsOverviewData } from '../interfaces/analytics-overview-data.interface.js';
import { AnalyticsPeriodData } from '../interfaces/analytics-period-data.interface.js';
import { AnalyticsSeriesPoint } from '../interfaces/analytics-series-point.interface.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';
import {
  deltaPct,
  ratioByBucket,
  seriesPoints,
  sharePct,
  sumByBucket,
} from '../rules/analytics-kpi.js';
import { occupancyByBucket } from '../rules/occupancy-by-bucket.js';
import { occupancyHeatmap } from '../rules/occupancy-heatmap.js';
import { occupancyWindows } from '../rules/occupancy-windows.js';
import { repeatVisitsPct } from '../rules/repeat-visits.js';
import { DashboardBucketFactory } from './dashboard-bucket.factory.js';

/** The five chart series of one period, one value per bucket. */
interface PeriodSeries {
  revenue: number[];
  visits: number[];
  avgCheck: number[];
  occupancyPct: number[];
  repeatVisitsPct: number[];
}

/** The five headline numbers of one period. */
interface PeriodTotals {
  revenue: number;
  visits: number;
  avgCheck: number;
  occupancyPct: number;
  repeatVisitsPct: number;
}

interface KpiInput {
  unit: MetricUnit;
  value: number;
  previous?: number;
  points: AnalyticsSeriesPoint[];
  previousPoints: AnalyticsSeriesPoint[];
}

const UPCOMING_STATUSES = [BookingStatus.PENDING, BookingStatus.CONFIRMED];

@Injectable()
export class AnalyticsOverviewFactory {
  constructor(private readonly buckets: DashboardBucketFactory) {}

  build(data: AnalyticsOverviewData): AnalyticsOverviewDto {
    const { range, current, previous } = data;
    const starts = this.buckets.bucketStarts(range);
    const previousStarts = this.buckets.bucketStartsForBounds(
      range.previousFrom,
      range.previousTo,
      range.granularity,
      range.timezone,
    );
    const now = this.series(current, starts, range);
    const before = previous && this.series(previous, previousStarts, range);
    const totals = this.totals(current);
    const previousTotals = previous && this.totals(previous);
    const kpi = (
      key: keyof PeriodSeries,
      unit: MetricUnit,
    ): AnalyticsKpiDto =>
      this.kpi({
        unit,
        value: totals[key],
        previous: previousTotals?.[key],
        points: seriesPoints(starts, range.to, now[key]),
        previousPoints: before
          ? seriesPoints(previousStarts, range.previousTo, before[key])
          : [],
      });
    const kpis: AnalyticsOverviewKpisDto = {
      revenue: kpi('revenue', MetricUnit.CURRENCY),
      visits: kpi('visits', MetricUnit.COUNT),
      avgCheck: kpi('avgCheck', MetricUnit.CURRENCY),
      occupancyPct: kpi('occupancyPct', MetricUnit.PERCENT),
      repeatVisitsPct: kpi('repeatVisitsPct', MetricUnit.PERCENT),
    };
    return {
      period: this.buckets.periodDto(range),
      previousPeriod: this.buckets.previousPeriodDto(range),
      currency: range.currency,
      granularity: range.granularity,
      kpis,
      bookings: this.bookings(data),
      revenueByKind: this.revenueByKind(current),
      occupancyHeatmap: this.heatmap(current),
    };
  }

  private kpi(input: KpiInput): AnalyticsKpiDto {
    const digits = input.unit === MetricUnit.COUNT ? 0 : input.unit === MetricUnit.PERCENT ? 1 : 2;
    const round = (value: number) => +value.toFixed(digits);
    const toDtos = (points: AnalyticsSeriesPoint[]) =>
      points.map((point) =>
        AnalyticsKpiPointDto.fromPoint({ ...point, value: round(point.value) }),
      );
    const compared = input.previous !== undefined;
    return {
      unit: input.unit,
      value: round(input.value),
      previous: compared ? round(input.previous!) : null,
      deltaPct: compared ? deltaPct(input.value, input.previous!) : null,
      higherIsBetter: true,
      points: toDtos(input.points),
      previousPoints: toDtos(input.previousPoints),
    };
  }

  private totals(period: AnalyticsPeriodData): PeriodTotals {
    const { revenue, cohort, occupancy } = period;
    return {
      revenue: money(revenue.total),
      visits: revenue.visits,
      avgCheck: money(revenue.avgCheck),
      occupancyPct: occupancy.result.summary.pct,
      repeatVisitsPct: repeatVisitsPct(
        cohort.summary.newVisits,
        cohort.summary.returningVisits,
      ),
    };
  }

  private series(
    period: AnalyticsPeriodData,
    starts: Date[],
    range: ResolvedRange,
  ): PeriodSeries {
    const services = sumByBucket(starts, period.completedSeries, (row) =>
      money(row.revenue),
    );
    const products = sumByBucket(starts, period.revenue.productSeries, (row) =>
      money(row.revenue),
    );
    const loyalty = sumByBucket(starts, period.loyaltySeries, (row) =>
      money(row.revenue),
    );
    const revenue = services.map(
      (amount, i) => amount + products[i] + loyalty[i],
    );
    const visits = sumByBucket(
      starts,
      period.completedSeries,
      (row) => row.count,
    );
    const cohortTotal = sumByBucket(
      starts,
      period.cohort.series,
      (row) => row.newVisits + row.returningVisits,
    );
    const cohortReturning = sumByBucket(
      starts,
      period.cohort.series,
      (row) => row.returningVisits,
    );
    return {
      revenue,
      visits,
      avgCheck: revenue.map((amount, i) =>
        visits[i] > 0 ? amount / visits[i] : 0,
      ),
      occupancyPct: occupancyByBucket(
        starts,
        occupancyWindows(
          period.occupancy.result,
          range.granularity,
          range.timezone,
        ),
      ),
      repeatVisitsPct: ratioByBucket(cohortReturning, cohortTotal),
    };
  }

  private bookings(data: AnalyticsOverviewData): AnalyticsBookingsSummaryDto {
    const snapshot = data.current.revenue.bookingSnapshot;
    const count = (status: BookingStatus) =>
      snapshot.byStatus.get(status)?.count ?? 0;
    return {
      total: snapshot.totalCount,
      completed: count(BookingStatus.COMPLETED),
      upcoming: UPCOMING_STATUSES.reduce((sum, s) => sum + count(s), 0),
      cancelled: count(BookingStatus.CANCELLED),
      noShow: count(BookingStatus.NO_SHOW),
      lostRevenue: money(data.lostRevenue),
    };
  }

  private revenueByKind(period: AnalyticsPeriodData): AnalyticsRevenueKindDto[] {
    const total = money(period.revenue.total);
    return period.revenue.byKind.map((row) => ({
      kind: row.kind,
      amount: money(row.revenue),
      sharePct: sharePct(money(row.revenue), total),
    }));
  }

  private heatmap(period: AnalyticsPeriodData): AnalyticsOccupancyHeatmapDto {
    return occupancyHeatmap(period.occupancy.result.byHourOfWeek);
  }
}

function money(value: Prisma.Decimal): number {
  return +value.toFixed(2);
}

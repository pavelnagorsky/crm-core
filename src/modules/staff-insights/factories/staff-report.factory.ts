import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { MetricUnit } from '../../dashboard/enums/metric-unit.enum.js';
import { AnalyticsKpiFactory } from '../../dashboard/factories/analytics-kpi.factory.js';
import { DashboardBucketFactory } from '../../dashboard/factories/dashboard-bucket.factory.js';
import { deltaPct, sharePct } from '../../dashboard/rules/analytics-kpi.js';
import { AnalyticsStaffRevenueMixDto } from '../dto/analytics-staff-revenue-mix.dto.js';
import { AnalyticsStaffRowDto } from '../dto/analytics-staff-row.dto.js';
import { AnalyticsStaffTilesDto } from '../dto/analytics-staff-tiles.dto.js';
import { AnalyticsStaffDto } from '../dto/analytics-staff.dto.js';
import { AnalyticsWeeklyLoadDto } from '../dto/analytics-weekly-load.dto.js';
import { StaffPerformanceMetrics } from '../interfaces/staff-performance-metrics.interface.js';
import { StaffReportData } from '../interfaces/staff-report-data.interface.js';
import { StaffReportPeriod } from '../interfaces/staff-report-period.interface.js';
import { staffTopServices } from '../rules/staff-top-services.js';

const TOP_SERVICES = 3;

const round1 = (value: number) => +value.toFixed(1);
const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);

/** Bookings the cancel and no-show share is counted over, and the lost part of them, per master. */
function lostShare(period: StaffReportPeriod): { lost: number; handled: number } {
  return {
    lost: sum(period.lost.map((row) => row.count)),
    handled: sum(period.handled.map((row) => row.count)),
  };
}

@Injectable()
export class StaffReportFactory {
  constructor(
    private readonly buckets: DashboardBucketFactory,
    private readonly kpis: AnalyticsKpiFactory,
  ) {}

  build(data: StaffReportData): AnalyticsStaffDto {
    const { range } = data;
    const rows = this.rows(data);
    const whole = data.current.occupancy.summary;
    const loss = lostShare(data.current);
    const revenue = sum(rows.map((row) => row.revenue)) + this.withoutStaff(data);
    const previousRevenue = this.previousRevenue(data);
    return {
      period: this.buckets.periodDto(range),
      previousPeriod: this.buckets.previousPeriodDto(range),
      currency: range.currency,
      tiles: this.tiles(data),
      rows,
      totals: {
        revenue: +revenue.toFixed(2),
        revenueDeltaPct:
          previousRevenue === undefined ? null : deltaPct(revenue, previousRevenue),
        withoutStaffRevenue: this.withoutStaff(data),
        occupancyPct: whole.capacityMinutes > 0 ? round1(whole.pct) : null,
        cancelNoShowPct: sharePct(loss.lost, loss.handled),
      },
      weeklyLoad: this.weeklyLoad(data, rows),
      revenueMix: this.revenueMix(data, rows),
    };
  }

  private withoutStaff(data: StaffReportData): number {
    return +(data.performance.withoutStaffRevenue?.toNumber() ?? 0).toFixed(2);
  }

  /** Revenue of the previous period with the same parts as the current total; undefined without comparison. */
  private previousRevenue(data: StaffReportData): number | undefined {
    if (!data.previous) return undefined;
    return sum(data.performance.rows.map((row) => row.previous?.revenue.toNumber() ?? 0));
  }

  private metrics(data: StaffReportData, staffId: string): StaffPerformanceMetrics | undefined {
    return data.performance.rows.find((row) => row.staffId === staffId)?.current;
  }

  private rows(data: StaffReportData): AnalyticsStaffRowDto[] {
    const { current } = data;
    const ids = new Set([
      ...data.performance.rows.map((row) => row.staffId),
      ...Object.keys(current.occupancy.byStaff),
    ]);
    const handled = new Map(current.handled.map((row) => [row.staffId, row]));
    const lost = new Map(current.lost.map((row) => [row.staffId, row.count]));
    return [...ids]
      .map((staffId): AnalyticsStaffRowDto => {
        const performance = data.performance.rows.find((row) => row.staffId === staffId);
        const now = performance?.current;
        const revenue = now?.revenue.toNumber() ?? 0;
        const visits = now?.visits ?? 0;
        const load = current.occupancy.byStaff[staffId];
        const lostCount = lost.get(staffId) ?? 0;
        return {
          staffId,
          name: data.names.get(staffId) ?? handled.get(staffId)?.staffName ?? '',
          revenue: +revenue.toFixed(2),
          revenueDeltaPct: performance?.previous
            ? deltaPct(revenue, performance.previous.revenue.toNumber())
            : null,
          visits,
          avgCheck: visits > 0 ? +(revenue / visits).toFixed(2) : 0,
          occupancyPct: load && load.capacityMinutes > 0 ? round1(load.pct) : null,
          newClients: current.newClients.get(staffId) ?? 0,
          repeatPct: now?.repeatClientsPercent ?? 0,
          cancelNoShowCount: lostCount,
          cancelNoShowPct: sharePct(lostCount, handled.get(staffId)?.count ?? 0),
          rating: data.ratings.get(staffId)?.average ?? null,
        };
      })
      .filter(
        (row) =>
          row.revenue > 0 ||
          row.visits > 0 ||
          row.occupancyPct !== null ||
          row.cancelNoShowCount > 0,
      )
      .sort((left, right) => right.revenue - left.revenue || left.name.localeCompare(right.name));
  }

  private tiles(data: StaffReportData): AnalyticsStaffTilesDto {
    const { current, previous } = data;
    const tile = (
      unit: MetricUnit,
      value: number,
      previousValue: number | undefined,
      higherIsBetter = true,
    ) =>
      this.kpis.fromPoints({
        unit,
        value,
        previous: previousValue,
        higherIsBetter,
        points: [],
        previousPoints: [],
      });
    const occupancy = (period: StaffReportPeriod) => period.occupancy.summary.pct;
    const loss = (period: StaffReportPeriod) => {
      const { lost, handled } = lostShare(period);
      return sharePct(lost, handled);
    };
    const newClients = (period: StaffReportPeriod) => sum(period.newClients.values());
    const repeat = (metrics: StaffPerformanceMetrics[]) =>
      sharePct(
        sum(metrics.map((item) => item.repeatClients)),
        sum(metrics.map((item) => item.clients)),
      );
    const currentMetrics = data.performance.rows.map((row) => row.current);
    const previousMetrics = data.performance.rows.flatMap((row) =>
      row.previous ? [row.previous] : [],
    );
    const rated = [...data.ratings.values()].filter((item) => item.average !== null);
    const reviews = sum(rated.map((item) => item.count));
    const rating =
      reviews > 0
        ? round1(sum(rated.map((item) => item.average! * item.count)) / reviews)
        : null;
    return {
      avgOccupancyPct: tile(MetricUnit.PERCENT, occupancy(current), previous && occupancy(previous)),
      repeatPct: tile(
        MetricUnit.PERCENT,
        repeat(currentMetrics),
        previous && repeat(previousMetrics),
      ),
      newClients: tile(MetricUnit.COUNT, newClients(current), previous && newClients(previous)),
      avgRating: rating,
      cancelNoShowPct: tile(MetricUnit.PERCENT, loss(current), previous && loss(previous), false),
    };
  }

  private weeklyLoad(
    data: StaffReportData,
    rows: AnalyticsStaffRowDto[],
  ): AnalyticsWeeklyLoadDto {
    const { occupancy } = data.current;
    const starts = Object.keys(occupancy.byWeek).sort();
    const previous = data.previous?.occupancy.summary;
    return {
      weeks: starts.map((from) => ({ from, to: TimeUtils.addDaysStr(from, 6) })),
      staff: rows
        .filter((row) => row.occupancyPct !== null)
        .map((row) => ({
          staffId: row.staffId,
          name: row.name,
          values: starts.map((week) =>
            round1(occupancy.byStaffWeek[row.staffId]?.[week]?.pct ?? 0),
          ),
        })),
      salonAvg: starts.map((week) => round1(occupancy.byWeek[week]?.pct ?? 0)),
      previousSalonAvgPct: previous && previous.capacityMinutes > 0 ? round1(previous.pct) : null,
    };
  }

  private revenueMix(
    data: StaffReportData,
    rows: AnalyticsStaffRowDto[],
  ): AnalyticsStaffRevenueMixDto[] {
    const products = new Map(data.products.map((row) => [row.staffId, row.revenue.toNumber()]));
    return rows.map((row) => {
      const clients = this.metrics(data, row.staffId)?.clients ?? 0;
      return {
        staffId: row.staffId,
        name: row.name,
        topServices: staffTopServices(data.services, row.staffId, TOP_SERVICES).map((item) => ({
          serviceId: item.serviceId,
          title: item.title,
          sharePct: item.sharePct,
          amount: +item.amount.toFixed(2),
        })),
        productsAmount: +(products.get(row.staffId) ?? 0).toFixed(2),
        newClientsPct: sharePct(row.newClients, clients),
      };
    });
  }
}

import { Injectable } from '@nestjs/common';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { AnalyticsKpiFactory } from '../../../dashboard/factories/analytics-kpi.factory.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { AnalyticsTimeline } from '../../../dashboard/interfaces/analytics-timeline.interface.js';
import { sharePct, sumByBucket } from '../../../dashboard/rules/analytics-kpi.js';
import { AnalyticsClientsBucketDto } from '../dto/analytics-clients-bucket.dto.js';
import { AnalyticsClientsTilesDto } from '../dto/analytics-clients-tiles.dto.js';
import { AnalyticsClientsDto } from '../dto/analytics-clients.dto.js';
import {
  ClientsPeriodData,
  ClientsReportData,
} from '../interfaces/clients-report-data.interface.js';
import { cohortMonths } from '../rules/client-cohorts.js';

/** Clients who came in the period and were not new in it: a client is new or returning, not both. */
function returning(period: ClientsPeriodData): number {
  const { activeClients, newVisits } = period.cohort.summary;
  return Math.max(activeClients - newVisits, 0);
}

/** The per-bucket numbers of one period. */
interface PeriodBuckets {
  active: number[];
  newClients: number[];
  intervalDays: number[];
}

@Injectable()
export class ClientsReportFactory {
  constructor(
    private readonly buckets: DashboardBucketFactory,
    private readonly kpis: AnalyticsKpiFactory,
  ) {}

  build(data: ClientsReportData): AnalyticsClientsDto {
    const { range, current, previous } = data;
    const timeline = this.kpis.timeline(range);
    const now = this.periodBuckets(timeline.starts, current);
    const before = previous && this.periodBuckets(timeline.previousStarts, previous);
    return {
      period: this.buckets.periodDto(range),
      previousPeriod: this.buckets.previousPeriodDto(range),
      currency: range.currency,
      granularity: range.granularity,
      tiles: this.tiles(data, timeline, now, before),
      series: this.series(timeline, now, before),
      cohorts: cohortMonths(
        data.cohortMonths,
        data.cohorts,
        range.timezone,
        data.now,
      ).map((cohort) => ({
        month: cohort.month.toISOString(),
        newClients: cohort.newClients,
        returned30Pct: cohort.returned30Pct,
        returned60Pct: cohort.returned60Pct,
        returned90Pct: cohort.returned90Pct,
      })),
      topClients: data.topClients.map((client) => ({
        clientId: client.clientId,
        name: `${client.firstName} ${client.lastName}`.trim(),
        visits: client.visits,
        amount: +client.amount.toFixed(2),
        lastVisitAt: client.lastVisitAt.toISOString(),
        favouriteStaffName: client.favouriteStaffName,
      })),
    };
  }

  private periodBuckets(
    starts: readonly Date[],
    period: ClientsPeriodData,
  ): PeriodBuckets {
    return {
      active: sumByBucket(starts, period.cohort.series, (row) => row.activeClients),
      newClients: sumByBucket(starts, period.cohort.series, (row) => row.newVisits),
      intervalDays: sumByBucket(
        starts,
        period.intervals.series,
        (row) => row.avgDays,
      ),
    };
  }

  private tiles(
    data: ClientsReportData,
    timeline: AnalyticsTimeline,
    now: PeriodBuckets,
    before: PeriodBuckets | undefined,
  ): AnalyticsClientsTilesDto {
    const { current, previous } = data;
    const count = (
      value: number,
      previousValue: number | undefined,
      values: number[],
      previousValues: number[] | undefined,
    ) =>
      this.kpis.build(timeline, {
        unit: MetricUnit.COUNT,
        value,
        previous: previousValue,
        higherIsBetter: true,
        values,
        previousValues,
      });
    return {
      clients: count(
        current.cohort.summary.activeClients,
        previous?.cohort.summary.activeClients,
        now.active,
        before?.active,
      ),
      newClients: count(
        current.cohort.summary.newVisits,
        previous?.cohort.summary.newVisits,
        now.newClients,
        before?.newClients,
      ),
      returningClients: count(
        returning(current),
        previous && returning(previous),
        now.active.map((active, i) => Math.max(active - now.newClients[i], 0)),
        before?.active.map((active, i) => Math.max(active - before.newClients[i], 0)),
      ),
      // Counted over the previous period's new clients: it has no previous value and no series,
      // and no value until one of them has had the 60 days.
      returnedPct: data.returned.eligible
        ? this.kpis.fromPoints({
            unit: MetricUnit.PERCENT,
            value: sharePct(data.returned.returned, data.returned.eligible),
            higherIsBetter: true,
            points: [],
            previousPoints: [],
          })
        : null,
      avgIntervalDays: this.kpis.build(timeline, {
        unit: MetricUnit.DAYS,
        value: current.intervals.summary.avgDays,
        previous: previous?.intervals.summary.avgDays,
        higherIsBetter: false,
        values: now.intervalDays,
        previousValues: before?.intervalDays,
      }),
    };
  }

  private series(
    timeline: AnalyticsTimeline,
    now: PeriodBuckets,
    before: PeriodBuckets | undefined,
  ): AnalyticsClientsBucketDto[] {
    return timeline.starts.map((from, i) => ({
      from: from.toISOString(),
      to: (timeline.starts[i + 1] ?? timeline.end).toISOString(),
      newClients: now.newClients[i],
      returningClients: Math.max(now.active[i] - now.newClients[i], 0),
      previousTotal: before ? (before.active[i] ?? 0) : null,
    }));
  }
}

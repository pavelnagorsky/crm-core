import { Injectable } from '@nestjs/common';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { AnalyticsKpiFactory } from '../../../dashboard/factories/analytics-kpi.factory.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { AnalyticsTimeline } from '../../../dashboard/interfaces/analytics-timeline.interface.js';
import { sharePct } from '../../../dashboard/rules/analytics-kpi.js';
import { AnalyticsBookingTileDto } from '../dto/analytics-booking-tile.dto.js';
import { AnalyticsBookingsDayDto } from '../dto/analytics-bookings-day.dto.js';
import { AnalyticsBookingsTilesDto } from '../dto/analytics-bookings-tiles.dto.js';
import { AnalyticsBookingsDto } from '../dto/analytics-bookings.dto.js';
import {
  BookingsPeriodData,
  BookingsReportData,
} from '../interfaces/bookings-report-data.interface.js';
import { bookingChannels } from '../rules/booking-channels.js';
import { BookingsBuckets, bookingsBuckets } from '../rules/bookings-buckets.js';
import { leadTimeTotals } from '../rules/lead-time.js';
import { BookingStatus } from '@prisma/client';

type BucketKey = keyof BookingsBuckets;

@Injectable()
export class BookingsReportFactory {
  constructor(
    private readonly buckets: DashboardBucketFactory,
    private readonly kpis: AnalyticsKpiFactory,
  ) {}

  build(data: BookingsReportData): AnalyticsBookingsDto {
    const { range, current, previous } = data;
    const timeline = this.kpis.timeline(range);
    const now = bookingsBuckets(timeline.starts, current.series);
    const before =
      previous && bookingsBuckets(timeline.previousStarts, previous.series);
    return {
      period: this.buckets.periodDto(range),
      previousPeriod: this.buckets.previousPeriodDto(range),
      currency: range.currency,
      granularity: range.granularity,
      tiles: this.tiles(timeline, current, previous, now, before),
      daily: this.daily(timeline, now, before),
      channels: bookingChannels(data.channels),
      leadTime: leadTimeTotals(data.leadTimes),
      cancellations: {
        byClient: data.cancellations.byClient,
        bySalon: data.cancellations.bySalon,
        lateCount: data.cancellations.late,
        noShow: current.snapshot.byStatus.get(BookingStatus.NO_SHOW)?.count ?? 0,
      },
      noShowClients: data.noShowClients.map((client) => ({
        clientId: client.clientId,
        name: `${client.firstName} ${client.lastName}`.trim(),
        noShows: client.noShows,
        cancellations: client.cancellations,
        bookings: client.bookings,
        lastVisitAt: client.lastVisitAt?.toISOString() ?? null,
      })),
    };
  }

  private tiles(
    timeline: AnalyticsTimeline,
    current: BookingsPeriodData,
    previous: BookingsPeriodData | undefined,
    now: BookingsBuckets,
    before: BookingsBuckets | undefined,
  ): AnalyticsBookingsTilesDto {
    const count = (period: BookingsPeriodData, status: BookingStatus) =>
      period.snapshot.byStatus.get(status)?.count ?? 0;
    const total = current.snapshot.totalCount;
    const tile = (
      key: BucketKey,
      status: BookingStatus,
      higherIsBetter: boolean,
    ): AnalyticsBookingTileDto => ({
      kpi: this.kpis.build(timeline, {
        unit: MetricUnit.COUNT,
        value: count(current, status),
        previous: previous && count(previous, status),
        higherIsBetter,
        values: now[key],
        previousValues: before?.[key],
      }),
      sharePct: sharePct(count(current, status), total),
    });
    return {
      total: this.kpis.build(timeline, {
        unit: MetricUnit.COUNT,
        value: total,
        previous: previous?.snapshot.totalCount,
        higherIsBetter: true,
        values: now.total,
        previousValues: before?.total,
      }),
      completed: tile('completed', BookingStatus.COMPLETED, true),
      cancelled: tile('cancelled', BookingStatus.CANCELLED, false),
      noShow: tile('noShow', BookingStatus.NO_SHOW, false),
      lostRevenue: this.kpis.build(timeline, {
        unit: MetricUnit.CURRENCY,
        value: +current.lostRevenue.toFixed(2),
        previous: previous && +previous.lostRevenue.toFixed(2),
        higherIsBetter: false,
        values: now.lostRevenue,
        previousValues: before?.lostRevenue,
      }),
    };
  }

  private daily(
    timeline: AnalyticsTimeline,
    now: BookingsBuckets,
    before: BookingsBuckets | undefined,
  ): AnalyticsBookingsDayDto[] {
    return timeline.starts.map((from, i) => ({
      from: from.toISOString(),
      to: (timeline.starts[i + 1] ?? timeline.end).toISOString(),
      completed: now.completed[i],
      upcoming: now.upcoming[i],
      cancelled: now.cancelled[i],
      noShow: now.noShow[i],
      previousTotal: before ? (before.total[i] ?? 0) : null,
    }));
  }
}

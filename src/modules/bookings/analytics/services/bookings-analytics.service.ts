import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { WidgetMetaDto } from '../../../dashboard/dto/widget-meta.dto.js';
import { WidgetDto } from '../../../dashboard/dto/widget.dto.js';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { WidgetKind } from '../../../dashboard/enums/widget-kind.enum.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { DashboardMetricFactory } from '../../../dashboard/factories/dashboard-metric.factory.js';
import { DashboardSeriesFactory } from '../../../dashboard/factories/dashboard-series.factory.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { DashboardRangeService } from '../../../dashboard/services/dashboard-range.service.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { BookingTrafficService } from '../../../booking-traffic/services/booking-traffic.service.js';
import {
  emptyTrafficSourceTotals,
  trafficSourceBreakdown,
  trafficSourceLabels,
  trafficSourceTable,
} from '../../../dashboard/rules/traffic-source-widgets.js';
import { BookingsAggregatesService } from '../../aggregates/services/bookings-aggregates.service.js';
import { AggregateRange } from '../../interfaces/aggregate-range.interface.js';
import { AggregateSnapshot } from '../../interfaces/aggregate-snapshot.interface.js';
import { BookingsAnalyticsRequestDto } from '../dto/bookings-analytics-request.dto.js';
import { BookingsAnalyticsWidgetKey } from '../enums/bookings-analytics-widget-key.enum.js';
import { BookingsAnalyticsContext } from '../interfaces/bookings-analytics-context.interface.js';
import { OccupancyData } from '../interfaces/occupancy-data.interface.js';
import { OccupancyHeadline } from '../interfaces/occupancy-headline.interface.js';
import { OccupancyReadService } from '../../../occupancy/services/occupancy-read.service.js';
import { OccupancyCalculationResult } from '../../../occupancy/interfaces/occupancy-calculation-result.interface.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';

// "Visits held" denominator: due visits (start time passed) with an active outcome.
const DUE_DENOMINATOR: BookingStatus[] = [
  BookingStatus.COMPLETED,
  BookingStatus.CONFIRMED,
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
];
const HELD_NUMERATOR: BookingStatus[] = [
  BookingStatus.COMPLETED,
  BookingStatus.CONFIRMED,
];

const EMPTY_OCCUPANCY: OccupancyData = {
  bookedMinutes: 0,
  capacityMinutes: 0,
  bookedByBucket: [],
};

@Injectable()
export class BookingsAnalyticsService {
  constructor(
    private readonly rangeService: DashboardRangeService,
    private readonly aggregates: BookingsAggregatesService,
    private readonly occupancy: OccupancyReadService,
    private readonly metricFactory: DashboardMetricFactory,
    private readonly seriesFactory: DashboardSeriesFactory,
    private readonly buckets: DashboardBucketFactory,
    private readonly traffic: BookingTrafficService,
    private readonly locale: LocaleService,
  ) {}

  async getWidgets(
    locationId: string,
    dto: BookingsAnalyticsRequestDto,
  ): Promise<WidgetDto[]> {
    const ctx = await this.buildContext(locationId, dto);
    return dto.keys.map((key) => this.buildWidget(key, ctx));
  }

  private buildWidget(
    key: BookingsAnalyticsWidgetKey,
    ctx: BookingsAnalyticsContext,
  ): WidgetDto {
    switch (key) {
      case BookingsAnalyticsWidgetKey.OCCUPANCY:
        return this.occupancyWidget(key, ctx);
      case BookingsAnalyticsWidgetKey.VISITS_HELD:
        return this.visitsHeldWidget(key, ctx);
      case BookingsAnalyticsWidgetKey.LOST_REVENUE:
        return this.lostRevenueWidget(key, ctx);
      case BookingsAnalyticsWidgetKey.PENDING_CONFIRMATION:
        return this.pendingConfirmationWidget(key, ctx);
      case BookingsAnalyticsWidgetKey.TRAFFIC_SOURCES:
        return this.trafficSourcesWidget(key, ctx);
      case BookingsAnalyticsWidgetKey.BOOKINGS_BY_TRAFFIC_SOURCE:
        return this.bookingsByTrafficSourceWidget(key, ctx);
      default: {
        const _exhaustive: never = key;
        throw new Error(
          `Unhandled bookings-analytics widget key: ${_exhaustive}`,
        );
      }
    }
  }

  // ── widgets ──────────────────────────────────────────────────────────────

  private occupancyWidget(
    key: BookingsAnalyticsWidgetKey,
    ctx: BookingsAnalyticsContext,
  ): WidgetDto {
    const occupancy = ctx.occupancy ?? EMPTY_OCCUPANCY;
    const bookedMinutes = occupancy.bookedMinutes;
    const bookedHours = minutesToHours(bookedMinutes);
    const capacityHours = minutesToHours(occupancy.capacityMinutes);

    return {
      key,
      kind: WidgetKind.METRIC,
      metric: this.metricFactory.build({
        value: occupancyPercent(occupancy),
        previousValue: ctx.previousOccupancy
          ? occupancyPercent(ctx.previousOccupancy)
          : undefined,
        unit: MetricUnit.PERCENT,
        higherIsBetter: true,
        // Spark is the current period only; the previous window has no bucket series.
        spark: this.bookedHoursSpark(ctx.range, occupancy.bookedByBucket),
      }),
      // "booked" and "capacity" in hours so the card can render "18 of 30 hours".
      breakdown: {
        dimension: 'hours',
        items: [
          { id: 'booked', label: 'Booked', value: bookedHours },
          { id: 'capacity', label: 'Capacity', value: capacityHours },
        ],
        total: capacityHours,
      },
      meta: this.buildMeta(ctx, false),
    };
  }

  private visitsHeldWidget(
    key: BookingsAnalyticsWidgetKey,
    ctx: BookingsAnalyticsContext,
  ): WidgetDto {
    return {
      key,
      kind: WidgetKind.METRIC,
      metric: this.metricFactory.build({
        value: visitsHeldPercent(ctx.pastSnapshot),
        previousValue: ctx.previousVisitsHeld,
        unit: MetricUnit.PERCENT,
        higherIsBetter: true,
      }),
      meta: this.buildMeta(ctx, false),
    };
  }

  private lostRevenueWidget(
    key: BookingsAnalyticsWidgetKey,
    ctx: BookingsAnalyticsContext,
  ): WidgetDto {
    return {
      key,
      kind: WidgetKind.METRIC,
      metric: this.metricFactory.build({
        value: money(ctx.lostRevenue ?? MoneyUtils.decimal(0)),
        previousValue:
          ctx.previousLostRevenue !== undefined
            ? money(ctx.previousLostRevenue)
            : undefined,
        unit: MetricUnit.CURRENCY,
        higherIsBetter: false,
      }),
      meta: this.buildMeta(ctx, true),
    };
  }

  private pendingConfirmationWidget(
    key: BookingsAnalyticsWidgetKey,
    ctx: BookingsAnalyticsContext,
  ): WidgetDto {
    return {
      key,
      kind: WidgetKind.METRIC,
      metric: this.metricFactory.build({
        value: ctx.pendingCount ?? 0,
        unit: MetricUnit.COUNT,
        higherIsBetter: false,
      }),
      meta: this.buildMeta(ctx, false),
    };
  }

  private trafficSourcesWidget(
    key: BookingsAnalyticsWidgetKey,
    ctx: BookingsAnalyticsContext,
  ): WidgetDto {
    return {
      key,
      kind: WidgetKind.TABLE,
      table: trafficSourceTable(
        ctx.trafficTotals ?? emptyTrafficSourceTotals(),
        ctx.trafficViews ?? null,
        trafficSourceLabels(this.locale.get()),
      ),
      meta: this.buildMeta(ctx, true, false),
    };
  }

  private bookingsByTrafficSourceWidget(
    key: BookingsAnalyticsWidgetKey,
    ctx: BookingsAnalyticsContext,
  ): WidgetDto {
    return {
      key,
      kind: WidgetKind.BREAKDOWN,
      breakdown: trafficSourceBreakdown(
        ctx.trafficTotals ?? emptyTrafficSourceTotals(),
        trafficSourceLabels(this.locale.get()),
      ),
      meta: this.buildMeta(ctx, false, false),
    };
  }

  // ── data plumbing ────────────────────────────────────────────────────────

  private async buildContext(
    locationId: string,
    dto: BookingsAnalyticsRequestDto,
  ): Promise<BookingsAnalyticsContext> {
    const range = await this.rangeService.resolve(locationId, dto);
    const now = new Date();
    const compare = range.compareWithPrevious;
    const fullRange = this.rangeFor(locationId, dto, range.from, range.to);
    const previousFullRange = this.rangeFor(
      locationId,
      dto,
      range.previousFrom,
      range.previousTo,
    );

    const needs = (key: BookingsAnalyticsWidgetKey) => dto.keys.includes(key);
    const needsVisitsHeld = needs(BookingsAnalyticsWidgetKey.VISITS_HELD);
    const needsLostRevenue = needs(BookingsAnalyticsWidgetKey.LOST_REVENUE);
    const needsOccupancy = needs(BookingsAnalyticsWidgetKey.OCCUPANCY);
    const needsTrafficTable = needs(BookingsAnalyticsWidgetKey.TRAFFIC_SOURCES);
    const needsTrafficTotals =
      needsTrafficTable ||
      needs(BookingsAnalyticsWidgetKey.BOOKINGS_BY_TRAFFIC_SOURCE);
    // Views are counted per page and widget, not per staff member.
    const needsTrafficViews = needsTrafficTable && !dto.staffId;

    // "Visits held" only counts visits whose start time has passed, so cap the upper bound at now.
    const pastTo = range.to < now ? range.to : now;
    const pastRange = this.rangeFor(locationId, dto, range.from, pastTo);
    const needsPastSnapshot = needsVisitsHeld && pastTo > range.from;

    const previousPastTo = range.previousTo < now ? range.previousTo : now;
    const previousPastRange = this.rangeFor(
      locationId,
      dto,
      range.previousFrom,
      previousPastTo,
    );
    const needsPreviousPastSnapshot =
      compare && needsVisitsHeld && previousPastTo > range.previousFrom;

    const [
      pastSnapshot,
      previousPastSnapshot,
      lostRevenue,
      previousLostRevenue,
      pendingSnapshot,
      occupancy,
      previousOccupancy,
      trafficTotals,
      trafficViews,
    ] = await Promise.all([
      needsPastSnapshot ? this.aggregates.snapshot(pastRange) : undefined,
      needsPreviousPastSnapshot
        ? this.aggregates.snapshot(previousPastRange)
        : undefined,
      needsLostRevenue ? this.aggregates.lostRevenue(fullRange) : undefined,
      compare && needsLostRevenue
        ? this.aggregates.lostRevenue(previousFullRange)
        : undefined,
      needs(BookingsAnalyticsWidgetKey.PENDING_CONFIRMATION)
        ? this.aggregates.snapshot(fullRange)
        : undefined,
      needsOccupancy
        ? this.loadOccupancy(locationId, dto, range)
        : undefined,
      compare && needsOccupancy
        ? this.loadPreviousOccupancy(locationId, dto, range)
        : undefined,
      needsTrafficTotals
        ? this.aggregates.trafficSourceTotals(fullRange)
        : undefined,
      needsTrafficViews
        ? this.traffic.trafficBySource(locationId, range.from, range.to)
        : null,
    ]);

    return {
      range,
      pastSnapshot,
      // 0 when the previous window has no due visits. Undefined (comparison off) must not be passed.
      previousVisitsHeld:
        compare && needsVisitsHeld
          ? visitsHeldPercent(previousPastSnapshot)
          : undefined,
      lostRevenue,
      previousLostRevenue,
      pendingCount: pendingSnapshot
        ? countFor(pendingSnapshot, [BookingStatus.PENDING])
        : undefined,
      occupancy,
      previousOccupancy,
      trafficTotals,
      trafficViews,
    };
  }

  /** Occupancy uses the same blocked-work-time calculation as the operational screens. */
  private async loadOccupancy(
    locationId: string,
    dto: BookingsAnalyticsRequestDto,
    range: ResolvedRange,
  ): Promise<OccupancyData> {
    const { result } = await this.loadOccupancyRange(locationId, dto, range);
    return {
      bookedMinutes: result.summary.bookedMinutes,
      capacityMinutes: result.summary.capacityMinutes,
      bookedByBucket: this.occupancyBuckets(range, result),
    };
  }

  /**
   * Same occupancy percent as the current window, over [previousFrom, previousTo). No bucket series:
   * the spark stays on the current period.
   */
  private async loadPreviousOccupancy(
    locationId: string,
    dto: BookingsAnalyticsRequestDto,
    range: ResolvedRange,
  ): Promise<OccupancyHeadline> {
    const window: ResolvedRange = {
      ...range,
      from: range.previousFrom,
      to: range.previousTo,
    };
    const { result } = await this.loadOccupancyRange(locationId, dto, window);
    return {
      bookedMinutes: result.summary.bookedMinutes,
      capacityMinutes: result.summary.capacityMinutes,
    };
  }

  private loadOccupancyRange(
    locationId: string,
    dto: BookingsAnalyticsRequestDto,
    range: ResolvedRange,
  ) {
    const from = TimeUtils.zonedDateStr(range.from, range.timezone);
    const to = TimeUtils.addDaysStr(
      TimeUtils.zonedDateStr(range.to, range.timezone),
      -1,
    );
    return this.occupancy.calculateRange(
      locationId,
      from,
      to,
      dto.staffId ? [dto.staffId] : undefined,
    );
  }

  private occupancyBuckets(
    range: ResolvedRange,
    result: OccupancyCalculationResult,
  ): { bucket: Date; bookedMinutes: number }[] {
    return this.buckets.bucketStarts(range).map((bucket) => {
      const date = TimeUtils.zonedDateStr(bucket, range.timezone);
      const parts = TimeUtils.toZonedParts(bucket, range.timezone);
      const value = this.occupancyBucket(range.granularity, result, date, parts.hour);
      return { bucket, bookedMinutes: value?.bookedMinutes ?? 0 };
    });
  }

  private occupancyBucket(
    granularity: SeriesGranularity,
    result: OccupancyCalculationResult,
    date: string,
    hour: number,
  ) {
    switch (granularity) {
      case SeriesGranularity.HOUR:
        return result.byHour[`${date}-${hour}`];
      case SeriesGranularity.DAY:
        return result.byDay[date];
      case SeriesGranularity.WEEK:
        return result.byWeek[weekStart(date)];
      case SeriesGranularity.MONTH:
        return result.byMonth[date.slice(0, 7)];
    }
  }

  private bookedHoursSpark(
    range: ResolvedRange,
    bookedByBucket: { bucket: Date; bookedMinutes: number }[],
  ): number[] {
    // serviceDuration per bucket, converted to hours. Uses the same bucket set the factory uses so
    // the array lines up positionally with the card's period.
    const byBucket = new Map<number, number>();
    for (const row of bookedByBucket)
      byBucket.set(row.bucket.getTime(), row.bookedMinutes);
    return this.buckets
      .bucketStarts(range)
      .map((b) => minutesToHours(byBucket.get(b.getTime()) ?? 0));
  }

  private rangeFor(
    locationId: string,
    dto: BookingsAnalyticsRequestDto,
    from: Date,
    to: Date,
  ): AggregateRange {
    const range: AggregateRange = { locationIds: [locationId], from, to };
    if (dto.staffId) range.staffId = dto.staffId;
    return range;
  }

  private buildMeta(
    ctx: BookingsAnalyticsContext,
    withCurrency: boolean,
    withPrevious = true,
  ): WidgetMetaDto {
    return {
      period: this.buckets.periodDto(ctx.range),
      previousPeriod:
        withPrevious && ctx.range.compareWithPrevious
          ? this.buckets.previousPeriodDto(ctx.range)
          : undefined,
      timezone: ctx.range.timezone,
      currency: withCurrency ? ctx.range.currency : undefined,
    };
  }
}

function countFor(snap: AggregateSnapshot, statuses: BookingStatus[]): number {
  let sum = 0;
  for (const s of statuses) sum += snap.byStatus.get(s)?.count ?? 0;
  return sum;
}

function occupancyPercent(data: OccupancyHeadline): number {
  return data.capacityMinutes > 0
    ? (data.bookedMinutes / data.capacityMinutes) * 100
    : 0;
}

function visitsHeldPercent(snap: AggregateSnapshot | undefined): number {
  const held = snap ? countFor(snap, HELD_NUMERATOR) : 0;
  const due = snap ? countFor(snap, DUE_DENOMINATOR) : 0;
  return due > 0 ? (held / due) * 100 : 0;
}

function weekStart(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return TimeUtils.addDaysStr(
    date,
    1 - TimeUtils.isoWeekday(year, month, day),
  );
}

function money(value: Prisma.Decimal): number {
  return Number(MoneyUtils.format(value));
}

function minutesToHours(minutes: number): number {
  return +(minutes / 60).toFixed(1);
}

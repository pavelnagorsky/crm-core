import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrdersAggregatesService } from '../../orders/aggregates/services/orders-aggregates.service.js';
import {
  BOOKING_SERIES_KEYS,
  CERTIFICATE_SERIES_KEYS,
  CERTIFICATE_SNAPSHOT_KEYS,
  BOOKING_SNAPSHOT_KEYS,
  PREVIOUS_BOOKING_SERIES_KEYS,
  PRODUCT_SERIES_KEYS,
  PRODUCT_SNAPSHOT_KEYS,
  REVENUE_STATUSES,
} from '../constants/dashboard-widget.constants.js';
import { DashboardWidgetsRequestDto } from '../dto/dashboard-widgets-request.dto.js';
import { DashboardWidgetKey } from '../enums/dashboard-widget-key.enum.js';
import { DashboardReadContext } from '../interfaces/dashboard-read-context.interface.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';
import {
  emptyProductSnapshot,
  emptySnapshot,
  wants,
  windowRange,
} from '../rules/dashboard-metrics.js';

/** The bounds of a window for the journal queries. */
function bounds(window: { from: Date; to: Date }) {
  return { from: window.from, to: window.to };
}

@Injectable()
export class DashboardContextService {
  constructor(
    private readonly bookingsAggregates: BookingsAggregatesService,
    private readonly ordersAggregates: OrdersAggregatesService,
    private readonly loyalty: LoyaltyFacade,
  ) {}
  async load(
    locationId: string,
    dto: DashboardWidgetsRequestDto,
    range: ResolvedRange,
  ): Promise<DashboardReadContext> {
    const selected = new Set(dto.keys);
    const compare = range.compareWithPrevious;
    const needsRevenueBySaleType = selected.has(
      DashboardWidgetKey.REVENUE_BY_SALE_TYPE,
    );
    const needsBookingSnapshot = wants(selected, BOOKING_SNAPSHOT_KEYS);
    const needsBookingSeries = wants(selected, BOOKING_SERIES_KEYS);
    const needsPreviousBookingSeries =
      compare && wants(selected, PREVIOUS_BOOKING_SERIES_KEYS);
    const needsProductSnapshot = wants(selected, PRODUCT_SNAPSHOT_KEYS);
    const needsProductSeries = wants(selected, PRODUCT_SERIES_KEYS);
    const needsPreviousProductSeries =
      compare && selected.has(DashboardWidgetKey.REVENUE_SERIES);
    const needsStaff = selected.has(DashboardWidgetKey.REVENUE_BY_STAFF);
    // Staff, service and category filters narrow revenue to what they own: certificates are none of it.
    const unfiltered = !dto.staffId && !dto.catalogItemId && !dto.categoryId;
    const needsCertificateSnapshot =
      unfiltered && wants(selected, CERTIFICATE_SNAPSHOT_KEYS);
    const needsCertificateSeries =
      unfiltered && wants(selected, CERTIFICATE_SERIES_KEYS);
    const needsPreviousCertificateSeries =
      compare && unfiltered && selected.has(DashboardWidgetKey.REVENUE_SERIES);
    const current = windowRange(locationId, dto, range.from, range.to);
    const previous = windowRange(
      locationId,
      dto,
      range.previousFrom,
      range.previousTo,
    );
    const [
      bookingSnapshot,
      previousBookingSnapshot,
      bookingSeries,
      previousBookingSeries,
      productSnapshot,
      previousProductSnapshot,
      productSeries,
      previousProductSeries,
      channelRows,
      heatmapCells,
      staffRevenueRows,
      staffCompletedRows,
      productStaffRows,
      trafficTotals,
      certificateRevenue,
      previousCertificateRevenue,
      certificateSeries,
      previousCertificateSeries,
    ] = await Promise.all([
      needsBookingSnapshot || needsRevenueBySaleType
        ? this.bookingsAggregates.snapshot(current)
        : Promise.resolve(emptySnapshot()),
      needsBookingSnapshot && compare
        ? this.bookingsAggregates.snapshot(previous)
        : Promise.resolve(undefined),
      needsBookingSeries
        ? this.bookingsAggregates.series(
            {
              ...current,
              granularity: range.granularity,
              timezone: range.timezone,
            },
            true,
          )
        : Promise.resolve([]),
      needsPreviousBookingSeries
        ? this.bookingsAggregates.series(
            {
              ...previous,
              granularity: range.granularity,
              timezone: range.timezone,
            },
            true,
          )
        : Promise.resolve([]),
      needsProductSnapshot || needsRevenueBySaleType
        ? this.ordersAggregates.productSalesSnapshot(current)
        : Promise.resolve(emptyProductSnapshot()),
      needsProductSnapshot && compare
        ? this.ordersAggregates.productSalesSnapshot(previous)
        : Promise.resolve(undefined),
      needsProductSeries
        ? this.ordersAggregates.productSalesSeries({
            ...current,
            granularity: range.granularity,
            timezone: range.timezone,
          })
        : Promise.resolve([]),
      needsPreviousProductSeries
        ? this.ordersAggregates.productSalesSeries({
            ...previous,
            granularity: range.granularity,
            timezone: range.timezone,
          })
        : Promise.resolve([]),
      selected.has(DashboardWidgetKey.BOOKINGS_BY_CHANNEL)
        ? this.bookingsAggregates.countByChannel(current)
        : Promise.resolve([]),
      selected.has(DashboardWidgetKey.BOOKINGS_HEATMAP)
        ? this.bookingsAggregates.heatmapByWeekdayHour(current, range.timezone)
        : Promise.resolve([]),
      needsStaff
        ? this.bookingsAggregates.countByStaff(current, REVENUE_STATUSES)
        : Promise.resolve([]),
      needsStaff
        ? this.bookingsAggregates.countByStaff(current, [
            BookingStatus.COMPLETED,
          ])
        : Promise.resolve([]),
      needsStaff
        ? this.ordersAggregates.productSalesByStaff(current)
        : Promise.resolve([]),
      selected.has(DashboardWidgetKey.BOOKINGS_BY_TRAFFIC_SOURCE)
        ? this.bookingsAggregates.trafficSourceTotals(current)
        : Promise.resolve(undefined),
      needsCertificateSnapshot
        ? this.loyalty.certificateRevenue({ locationId, ...bounds(current) })
        : Promise.resolve(MoneyUtils.decimal(0)),
      needsCertificateSnapshot && compare
        ? this.loyalty.certificateRevenue({ locationId, ...bounds(previous) })
        : Promise.resolve(undefined),
      needsCertificateSeries
        ? this.loyalty.certificateRevenueSeries({
            locationId,
            ...bounds(current),
            granularity: range.granularity,
            timezone: range.timezone,
          })
        : Promise.resolve([]),
      needsPreviousCertificateSeries
        ? this.loyalty.certificateRevenueSeries({
            locationId,
            ...bounds(previous),
            granularity: range.granularity,
            timezone: range.timezone,
          })
        : Promise.resolve([]),
    ]);
    return {
      locationId,
      dto,
      range,
      bookingSnapshot,
      previousBookingSnapshot,
      bookingSeries,
      previousBookingSeries,
      productSnapshot,
      previousProductSnapshot,
      productSeries,
      previousProductSeries,
      channelRows,
      heatmapCells,
      staffRevenueRows,
      staffCompletedRows,
      productStaffRows,
      trafficTotals,
      certificateRevenue,
      previousCertificateRevenue,
      certificateSeries,
      previousCertificateSeries,
    };
  }
}

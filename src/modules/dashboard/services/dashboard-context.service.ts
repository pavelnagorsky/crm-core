import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { allLimited } from '../../../shared/async/all-limited.js';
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

/** Dashboard queries in flight at once: one open dashboard must not take the whole connection pool. */
const DASHBOARD_QUERY_CONCURRENCY = 4;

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
    // Staff, service and category filters narrow revenue to what they own: certificates and abonements are none of it.
    const unfiltered = !dto.staffId && !dto.catalogItemId && !dto.categoryId;
    const needsLoyaltySnapshot =
      unfiltered && wants(selected, CERTIFICATE_SNAPSHOT_KEYS);
    const needsLoyaltySeries =
      unfiltered && wants(selected, CERTIFICATE_SERIES_KEYS);
    const needsPreviousLoyaltySeries =
      compare && unfiltered && selected.has(DashboardWidgetKey.REVENUE_SERIES);
    const needsLoyaltyBreakdown = unfiltered && needsRevenueBySaleType;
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
      loyaltyRevenue,
      previousLoyaltyRevenue,
      certificateMovement,
      abonementMovement,
      loyaltySeries,
      previousLoyaltySeries,
    ] = await allLimited([
      () => needsBookingSnapshot || needsRevenueBySaleType
        ? this.bookingsAggregates.snapshot(current)
        : Promise.resolve(emptySnapshot()),
      () => needsBookingSnapshot && compare
        ? this.bookingsAggregates.snapshot(previous)
        : Promise.resolve(undefined),
      () => needsBookingSeries
        ? this.bookingsAggregates.series(
            {
              ...current,
              granularity: range.granularity,
              timezone: range.timezone,
            },
            true,
          )
        : Promise.resolve([]),
      () => needsPreviousBookingSeries
        ? this.bookingsAggregates.series(
            {
              ...previous,
              granularity: range.granularity,
              timezone: range.timezone,
            },
            true,
          )
        : Promise.resolve([]),
      () => needsProductSnapshot || needsRevenueBySaleType
        ? this.ordersAggregates.productSalesSnapshot(current)
        : Promise.resolve(emptyProductSnapshot()),
      () => needsProductSnapshot && compare
        ? this.ordersAggregates.productSalesSnapshot(previous)
        : Promise.resolve(undefined),
      () => needsProductSeries
        ? this.ordersAggregates.productSalesSeries({
            ...current,
            granularity: range.granularity,
            timezone: range.timezone,
          })
        : Promise.resolve([]),
      () => needsPreviousProductSeries
        ? this.ordersAggregates.productSalesSeries({
            ...previous,
            granularity: range.granularity,
            timezone: range.timezone,
          })
        : Promise.resolve([]),
      () => selected.has(DashboardWidgetKey.BOOKINGS_BY_CHANNEL)
        ? this.bookingsAggregates.countByChannel(current)
        : Promise.resolve([]),
      () => selected.has(DashboardWidgetKey.BOOKINGS_HEATMAP)
        ? this.bookingsAggregates.heatmapByWeekdayHour(current, range.timezone)
        : Promise.resolve([]),
      () => needsStaff
        ? this.bookingsAggregates.countByStaff(current, REVENUE_STATUSES)
        : Promise.resolve([]),
      () => needsStaff
        ? this.bookingsAggregates.countByStaff(current, [
            BookingStatus.COMPLETED,
          ])
        : Promise.resolve([]),
      () => needsStaff
        ? this.ordersAggregates.productSalesByStaff(current)
        : Promise.resolve([]),
      () => selected.has(DashboardWidgetKey.BOOKINGS_BY_TRAFFIC_SOURCE)
        ? this.bookingsAggregates.trafficSourceTotals(current)
        : Promise.resolve(undefined),
      () => needsLoyaltySnapshot
        ? this.loyalty.loyaltyRevenue({ locationId, ...bounds(current) })
        : Promise.resolve(MoneyUtils.decimal(0)),
      () => needsLoyaltySnapshot && compare
        ? this.loyalty.loyaltyRevenue({ locationId, ...bounds(previous) })
        : Promise.resolve(undefined),
      () => needsLoyaltyBreakdown
        ? this.loyalty.certificateMovement({ locationId, ...bounds(current) })
        : Promise.resolve(undefined),
      () => needsLoyaltyBreakdown
        ? this.loyalty.abonementMovement({ locationId, ...bounds(current) })
        : Promise.resolve(undefined),
      () => needsLoyaltySeries
        ? this.loyalty.loyaltyRevenueSeries({
            locationId,
            ...bounds(current),
            granularity: range.granularity,
            timezone: range.timezone,
          })
        : Promise.resolve([]),
      () => needsPreviousLoyaltySeries
        ? this.loyalty.loyaltyRevenueSeries({
            locationId,
            ...bounds(previous),
            granularity: range.granularity,
            timezone: range.timezone,
          })
        : Promise.resolve([]),
    ], DASHBOARD_QUERY_CONCURRENCY);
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
      loyaltyRevenue,
      previousLoyaltyRevenue,
      certificateSales: certificateMovement?.sold ?? MoneyUtils.decimal(0),
      abonementSales: abonementMovement?.sold ?? MoneyUtils.decimal(0),
      loyaltySeries,
      previousLoyaltySeries,
    };
  }
}

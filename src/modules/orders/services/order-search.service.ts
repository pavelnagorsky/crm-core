import { Injectable } from '@nestjs/common';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { PaymentTrackingMode } from '../../location/enums/payment-tracking-mode.enum.js';
import { OrdersAggregatesService } from '../aggregates/services/orders-aggregates.service.js';
import { OrderSearchRequestDto } from '../dto/order-search-request.dto.js';
import { OrderStatusCountsRequestDto } from '../dto/order-status-counts-request.dto.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import { OrderStatusCount } from '../interfaces/order-status-count.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { OrderPersistenceService } from './order-persistence.service.js';

/** Far end of the period of "payment not marked": every order from the tracking start on. */
const UNMARKED_UNTIL = new Date('9999-01-01T00:00:00.000Z');

/**
 * The orders list: calendar-day filters count in the location timezone, "payment not marked"
 * takes the orders of the location's "not specified" list (same rule, from the tracking start).
 */
@Injectable()
export class OrderSearchService {
  constructor(
    private readonly locations: LocationService,
    private readonly persistence: OrderPersistenceService,
    private readonly aggregates: OrdersAggregatesService,
  ) {}

  async search(
    locationId: string,
    dto: OrderSearchRequestDto,
  ): Promise<PaginatedResult<OrderWithItems>> {
    const timezone = await this.dayFilterTimezone(locationId, dto);
    const unmarked = await this.unmarkedOrderIds(locationId, dto);
    if (unmarked && unmarked.length === 0)
      return { items: [], totalItems: 0 };
    return this.persistence.search(
      locationId,
      unmarked ? { ...dto, status: OrderStatus.ACTIVE } : dto,
      timezone,
      unmarked,
    );
  }

  async getStatusCounts(
    locationId: string,
    dto: OrderStatusCountsRequestDto,
  ): Promise<OrderStatusCount[]> {
    const timezone = await this.dayFilterTimezone(locationId, dto);
    const unmarked = await this.unmarkedOrderIds(locationId, dto);
    return this.persistence.getStatusCounts(
      locationId,
      dto,
      timezone,
      unmarked,
    );
  }

  private async dayFilterTimezone(
    locationId: string,
    dto: { dateFrom?: string; dateTo?: string },
  ): Promise<string | undefined> {
    if (!dto.dateFrom && !dto.dateTo) return undefined;
    return (await this.locations.getLocale(locationId)).timezone;
  }

  /** Undefined without the filter; an empty list when the location tracks nothing. */
  private async unmarkedOrderIds(
    locationId: string,
    dto: { paymentUnmarked?: boolean },
  ): Promise<string[] | undefined> {
    if (!dto.paymentUnmarked) return undefined;
    const tracking = await this.locations.getPaymentTracking(locationId);
    if (tracking.mode === PaymentTrackingMode.DISABLED) return [];
    return this.aggregates.notSpecifiedOrderIds({
      locationId,
      from: tracking.since,
      to: UNMARKED_UNTIL,
    });
  }
}

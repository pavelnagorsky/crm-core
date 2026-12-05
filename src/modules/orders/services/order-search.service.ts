import { Injectable } from '@nestjs/common';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { OrderSearchRequestDto } from '../dto/order-search-request.dto.js';
import { OrderStatusCountsRequestDto } from '../dto/order-status-counts-request.dto.js';
import { OrderStatusCount } from '../interfaces/order-status-count.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { OrderPersistenceService } from './order-persistence.service.js';

/** The orders list: calendar-day filters count in the location timezone. */
@Injectable()
export class OrderSearchService {
  constructor(
    private readonly locations: LocationService,
    private readonly persistence: OrderPersistenceService,
  ) {}

  async search(
    locationId: string,
    dto: OrderSearchRequestDto,
  ): Promise<PaginatedResult<OrderWithItems>> {
    return this.persistence.search(
      locationId,
      dto,
      await this.dayFilterTimezone(locationId, dto),
    );
  }

  async getStatusCounts(
    locationId: string,
    dto: OrderStatusCountsRequestDto,
  ): Promise<OrderStatusCount[]> {
    return this.persistence.getStatusCounts(
      locationId,
      dto,
      await this.dayFilterTimezone(locationId, dto),
    );
  }

  private async dayFilterTimezone(
    locationId: string,
    dto: { dateFrom?: string; dateTo?: string },
  ): Promise<string | undefined> {
    if (!dto.dateFrom && !dto.dateTo) return undefined;
    return (await this.locations.getLocale(locationId)).timezone;
  }
}

import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { ClientHistoryOrderBy } from '../../../../shared/client-history/enums/client-history-order-by.enum.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { ClientHistoryPage } from '../../../../shared/client-history/interfaces/client-history-page.interface.js';
import { ClientHistoryQuery } from '../../../../shared/client-history/interfaces/client-history-query.interface.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { ClientBookingHistoryRow } from '../../../bookings/interfaces/client-booking-history-row.interface.js';
import { ClientBookingHistoryService } from '../../../bookings/services/read/client-booking-history.service.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ClientProductRow } from '../../../orders/interfaces/client-product-row.interface.js';
import { ClientSaleRow } from '../../../orders/interfaces/client-sale-row.interface.js';
import { ClientOrderHistoryService } from '../../../orders/services/client-order-history.service.js';
import { ClientPaymentRow } from '../../../payments/interfaces/client-payment-row.interface.js';
import { ClientPaymentHistoryService } from '../../../payments/services/client-payment-history.service.js';
import { ClientBookingHistoryRequestDto } from '../dto/client-booking-history-request.dto.js';
import { ClientHistoryRequestDto } from '../dto/client-history-request.dto.js';
import { ClientHistoryCounts } from '../interfaces/client-history-counts.interface.js';
import { ClientHistoryOpenTarget } from '../interfaces/client-history-open-target.interface.js';
import { ClientHistoryResult } from '../interfaces/client-history-result.interface.js';
import {
  clientHistoryRange,
  clientHistoryTimezone,
} from '../rules/client-history-range.rules.js';
import { ClientHistoryAccessService } from './client-history-access.service.js';

/** A request resolved against the brand: the query of the lists and the locations of the brand. */
type Prepared = { query: ClientHistoryQuery; locations: Map<string, Location> };

/**
 * The lists of the client card history. The domains own the queries; this composes a page
 * with the location of each row and whether the caller can open it.
 */
@Injectable()
export class ClientHistoryService {
  constructor(
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
    private readonly bookingHistory: ClientBookingHistoryService,
    private readonly orderHistory: ClientOrderHistoryService,
    private readonly paymentHistory: ClientPaymentHistoryService,
    private readonly access: ClientHistoryAccessService,
  ) {}

  async bookings(
    token: TokenPayloadDto,
    brandId: string,
    clientId: string,
    dto: ClientBookingHistoryRequestDto,
  ): Promise<ClientHistoryResult<ClientBookingHistoryRow>> {
    const { query, locations } = await this.prepare(brandId, clientId, dto);
    const page = await this.bookingHistory.bookings({
      ...query,
      status: dto.status,
    });
    return this.result(
      token,
      page,
      locations,
      page.items.map((row) => ({
        locationId: row.locationId,
        bookingId: row.id,
        staffIds: row.staffIds,
      })),
    );
  }

  async sales(
    token: TokenPayloadDto,
    brandId: string,
    clientId: string,
    dto: ClientHistoryRequestDto,
  ): Promise<ClientHistoryResult<ClientSaleRow>> {
    const { query, locations } = await this.prepare(brandId, clientId, dto);
    const page = await this.orderHistory.sales(query);
    return this.result(
      token,
      page,
      locations,
      page.items.map((row) => ({
        locationId: row.locationId,
        bookingId: null,
      })),
    );
  }

  async products(
    token: TokenPayloadDto,
    brandId: string,
    clientId: string,
    dto: ClientHistoryRequestDto,
  ): Promise<ClientHistoryResult<ClientProductRow>> {
    const { query, locations } = await this.prepare(brandId, clientId, dto);
    const page = await this.orderHistory.products(query);
    return this.result(
      token,
      page,
      locations,
      page.items.map((row) => ({
        locationId: row.locationId,
        bookingId: row.bookingId,
      })),
    );
  }

  async payments(
    token: TokenPayloadDto,
    brandId: string,
    clientId: string,
    dto: ClientHistoryRequestDto,
  ): Promise<ClientHistoryResult<ClientPaymentRow>> {
    const { query, locations } = await this.prepare(brandId, clientId, dto);
    const page = await this.paymentHistory.payments(query);
    return this.result(
      token,
      page,
      locations,
      page.items.map((row) => ({
        locationId: row.locationId,
        bookingId: row.bookingId,
      })),
    );
  }

  /** Row counts of the lists without filters, and the locations where the client has any row. */
  async counts(
    brandId: string,
    clientId: string,
  ): Promise<ClientHistoryCounts> {
    await this.clients.findInBrand(brandId, clientId);
    const [
      locations,
      bookings,
      orders,
      payments,
      bookingPlaces,
      orderPlaces,
      paymentPlaces,
    ] = await Promise.all([
      this.locations.listByBrand(brandId),
      this.bookingHistory.count(brandId, clientId),
      this.orderHistory.counts(brandId, clientId),
      this.paymentHistory.count(brandId, clientId),
      this.bookingHistory.locationIds(brandId, clientId),
      this.orderHistory.locationIds(brandId, clientId),
      this.paymentHistory.locationIds(brandId, clientId),
    ]);
    const used = new Set([...bookingPlaces, ...orderPlaces, ...paymentPlaces]);
    return {
      bookings,
      sales: orders.sales,
      products: orders.products,
      payments,
      locations: locations
        .filter((location) => used.has(location.id))
        .map((location) => ({ id: location.id, name: location.name })),
    };
  }

  private async prepare(
    brandId: string,
    clientId: string,
    dto: ClientHistoryRequestDto,
  ): Promise<Prepared> {
    await this.clients.findInBrand(brandId, clientId);
    const locations = await this.locations.listByBrand(brandId);
    const timezone = clientHistoryTimezone(
      dto.timezone,
      locations[0]?.timezone,
    );
    return {
      locations: new Map(locations.map((location) => [location.id, location])),
      query: {
        brandId,
        clientId,
        locationId: dto.locationId,
        ...clientHistoryRange(dto.dateFrom, dto.dateTo, timezone),
        orderBy: dto.orderBy ?? ClientHistoryOrderBy.DATE,
        direction: dto.orderDirection ?? OrderDirection.DESC,
        page: dto.page,
        pageSize: dto.pageSize,
      },
    };
  }

  private async result<T extends { locationId: string }>(
    token: TokenPayloadDto,
    page: ClientHistoryPage<T>,
    locations: Map<string, Location>,
    targets: ClientHistoryOpenTarget[],
  ): Promise<ClientHistoryResult<T>> {
    const canOpen = await this.access.canOpen(token, targets);
    return {
      // A location deleted since the page was read has no name; its rows are left out.
      items: page.items.flatMap((row, index) => {
        const location = locations.get(row.locationId);
        return location
          ? [
              {
                row,
                locationName: location.name,
                timezone: location.timezone,
                canOpen: canOpen[index],
              },
            ]
          : [];
      }),
      totalItems: page.totalItems,
      totals: page.totals,
    };
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { BookingTrafficTouch, Prisma } from '@prisma/client';
import { enumOrder } from '../../../../shared/database/enum-order.js';
import { keysetWhere } from '../../../../shared/database/keyset-where.js';
import { stableOrderBy } from '../../../../shared/database/stable-order-by.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/active-business.where.js';
import { BookingSearchRequestDto } from '../../dto/booking-search-request.dto.js';
import { BookingExportRequestDto } from '../../export/dto/booking-export-request.dto.js';
import { BookingSearchOrderBy } from '../../enums/booking-search-order-by.enum.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingItemChoiceRow } from '../../interfaces/booking-item-choice-row.interface.js';
import { BookingPrices } from '../../interfaces/booking-prices.interface.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { BookingTrafficDetails } from '../../interfaces/booking-traffic-details.interface.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { catalogItemMatch } from '../../utils/catalog-item-filter.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';

const TOUCH_CHUNK = 1000;

@Injectable()
export class BookingReadService {
  constructor(private readonly db: DatabaseService) {}

  async findById(bookingId: string): Promise<BookingWithItems> {
    const booking = await this.db.booking.findFirst({
      where: {
        id: bookingId,
        deletedAt: null,
        location: ACTIVE_LOCATION_WHERE,
      },
      include: bookingWithItemsInclude,
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  /**
   * A booking with its items as it is now, a deleted one too, in the caller's transaction; null
   * when unknown. For subscribers that sync to the state of a visit (payroll).
   */
  findIncludingDeleted(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ): Promise<BookingWithItems | null> {
    return tx.booking.findUnique({
      where: { id: bookingId },
      include: bookingWithItemsInclude,
    });
  }

  async findByIdInLocation(
    locationId: string,
    bookingId: string,
  ): Promise<BookingWithItems> {
    const booking = await this.db.booking.findFirst({
      where: {
        id: bookingId,
        locationId,
        deletedAt: null,
        location: ACTIVE_LOCATION_WHERE,
      },
      include: bookingWithItemsInclude,
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  /**
   * The stored discount picks of a booking's items in booking order (the order of its price
   * lines), for the booking dialog preview; 404 when it is not a booking of the location.
   */
  async findDiscountChoices(
    locationId: string,
    bookingId: string,
  ): Promise<BookingItemChoiceRow[]> {
    const booking = await this.db.booking.findFirst({
      where: {
        id: bookingId,
        locationId,
        deletedAt: null,
        location: ACTIVE_LOCATION_WHERE,
      },
      select: {
        items: {
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          select: {
            serviceId: true,
            discountChoice: true,
            discountChoiceRuleId: true,
            abonementChoice: true,
            abonementAccountId: true,
          },
        },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking.items;
  }

  /**
   * `timezone` is the location timezone. It is required only when the calendar-day filters
   * (`startDateFrom`, `startDateTo`, `createdDateFrom`, `createdDateTo`) are set.
   */
  async search(
    locationId: string,
    dto: BookingSearchRequestDto,
    participantStaffId?: string,
    timezone?: string,
  ): Promise<PaginatedResult<BookingWithItems>> {
    const where = this.buildSearchWhere(
      locationId,
      dto,
      participantStaffId,
      timezone,
    );
    const direction = dto.orderDirection ?? OrderDirection.DESC;
    const orderBy = dto.orderBy ?? BookingSearchOrderBy.START_AT;

    if (orderBy === BookingSearchOrderBy.PRICE) {
      return this.searchByChargedPrice(where, dto, direction);
    }

    const [items, totalItems] = await Promise.all([
      this.db.booking.findMany({
        where,
        orderBy: stableOrderBy(
          this.searchOrderBy(orderBy, direction),
          direction,
        ),
        include: bookingWithItemsInclude,
        skip: (dto.page - 1) * dto.pageSize,
        take: dto.pageSize,
      }),
      this.db.booking.count({ where }),
    ]);

    return { items, totalItems };
  }

  /**
   * Up to `take` bookings after `after` in the list order and filters, for the export.
   * `timezone` as in `search`.
   */
  async exportPage(
    locationId: string,
    filter: BookingExportRequestDto,
    timezone: string | undefined,
    after: BookingWithItems | null,
    take: number,
  ): Promise<BookingWithItems[]> {
    const where = this.buildSearchWhere(
      locationId,
      filter,
      undefined,
      timezone,
    );
    const direction = filter.orderDirection ?? OrderDirection.DESC;
    const order = filter.orderBy ?? BookingSearchOrderBy.START_AT;
    if (order === BookingSearchOrderBy.PRICE)
      return this.exportPageByChargedPrice(where, direction, after, take);

    const orderBy = stableOrderBy(
      this.searchOrderBy(order, direction),
      direction,
    );
    const enums: Record<string, string[]> = after
      ? {
          status: await enumOrder(this.db, 'BookingStatus'),
          channel: await enumOrder(this.db, 'BookingChannel'),
          trafficSource: await enumOrder(this.db, 'TrafficSource'),
        }
      : {};
    return this.db.booking.findMany({
      where: after
        ? {
            AND: [
              where,
              keysetWhere<Prisma.BookingWhereInput>(orderBy, after, enums),
            ],
          }
        : where,
      orderBy,
      include: bookingWithItemsInclude,
      take,
    });
  }

  async getStatusCounts(
    locationId: string,
    participantStaffId?: string,
  ): Promise<{ status: BookingStatus; count: number }[]> {
    const rows = await this.db.booking.groupBy({
      by: ['status'],
      where: this.buildSearchWhere(locationId, {}, participantStaffId),
      _count: { _all: true },
    });
    return rows.map((r) => ({
      status: r.status as BookingStatus,
      count: r._count._all,
    }));
  }

  private catalogStaffFilter(
    staffIds: string[] | undefined,
    catalogItemIds: string[] | undefined,
  ): Prisma.BookingWhereInput | undefined {
    const staff = staffIds?.length ? staffIds : undefined;
    const catalogItems = catalogItemIds?.length ? catalogItemIds : undefined;
    if (staff && catalogItems) return catalogItemMatch(catalogItems, staff);
    if (staff) return { items: { some: { staffId: { in: staff } } } };
    if (catalogItems) return catalogItemMatch(catalogItems);
    return undefined;
  }

  private buildSearchWhere(
    locationId: string,
    dto: Partial<BookingSearchRequestDto>,
    participantStaffId?: string,
    timezone?: string,
  ): Prisma.BookingWhereInput {
    const where: Prisma.BookingWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
      deletedAt: null,
    };
    const and: Prisma.BookingWhereInput[] = [];

    if (dto.status) where.status = dto.status;
    if (dto.clientId) where.clientId = dto.clientId;
    const catalogFilter = this.catalogStaffFilter(
      dto.staffIds,
      dto.catalogItemIds,
    );
    if (catalogFilter) and.push(catalogFilter);
    if (participantStaffId)
      where.items = { some: { staffId: participantStaffId } };
    if (dto.startFrom || dto.startTo) {
      where.startAt = {};
      if (dto.startFrom) {
        (where.startAt as Prisma.DateTimeFilter).gte = new Date(dto.startFrom);
      }
      if (dto.startTo) {
        (where.startAt as Prisma.DateTimeFilter).lte = new Date(dto.startTo);
      }
    }
    if (dto.createdFrom || dto.createdTo) {
      where.createdAt = {};
      if (dto.createdFrom) {
        (where.createdAt as Prisma.DateTimeFilter).gte = new Date(
          dto.createdFrom,
        );
      }
      if (dto.createdTo) {
        (where.createdAt as Prisma.DateTimeFilter).lte = new Date(
          dto.createdTo,
        );
      }
    }
    if (dto.startDateFrom || dto.startDateTo) {
      and.push({
        startAt: TimeUtils.zonedDaysRange(
          dto.startDateFrom,
          dto.startDateTo,
          this.requireTimezone(timezone),
        ),
      });
    }
    if (dto.createdDateFrom || dto.createdDateTo) {
      and.push({
        createdAt: TimeUtils.zonedDaysRange(
          dto.createdDateFrom,
          dto.createdDateTo,
          this.requireTimezone(timezone),
        ),
      });
    }
    and.push(...this.trafficFilters(dto));
    if (and.length) where.AND = and;
    const search = dto.search?.trim();
    if (search) {
      const terms = search.split(regularExpressions.whitespace).filter(Boolean);
      where.OR = [
        { clientFirstName: { contains: search, mode: 'insensitive' } },
        { clientLastName: { contains: search, mode: 'insensitive' } },
        { clientPhone: { contains: search } },
        { clientEmail: { contains: search, mode: 'insensitive' } },
        {
          items: {
            some: { serviceTitle: { contains: search, mode: 'insensitive' } },
          },
        },
        {
          items: {
            some: { staffName: { contains: search, mode: 'insensitive' } },
          },
        },
        { notes: { contains: search, mode: 'insensitive' } },
        { internalNotes: { contains: search, mode: 'insensitive' } },
        { cancellationReason: { contains: search, mode: 'insensitive' } },
      ];
      if (terms.length > 1) {
        where.OR.push(
          {
            AND: terms.map((term) => ({
              OR: [
                { clientFirstName: { contains: term, mode: 'insensitive' } },
                { clientLastName: { contains: term, mode: 'insensitive' } },
              ],
            })),
          },
          {
            items: {
              some: {
                AND: terms.map((term) => ({
                  staffName: { contains: term, mode: 'insensitive' as const },
                })),
              },
            },
          },
        );
      }
    }

    return where;
  }

  /** Channel, source and acquisition filters of the bookings list. */
  private trafficFilters(
    dto: Partial<BookingSearchRequestDto>,
  ): Prisma.BookingWhereInput[] {
    const filters: Prisma.BookingWhereInput[] = [];
    if (dto.channels?.length) filters.push({ channel: { in: dto.channels } });
    const sources: Prisma.BookingWhereInput[] = [];
    if (dto.trafficSources?.length)
      sources.push({ trafficSource: { in: dto.trafficSources } });
    if (dto.trafficSourceNotSet) sources.push({ trafficSource: null });
    if (sources.length) filters.push({ OR: sources });
    const detail = dto.trafficSourceDetail?.trim();
    if (detail)
      filters.push({
        trafficSourceDetail: { equals: detail, mode: 'insensitive' },
      });
    const campaign = dto.utmCampaign?.trim();
    if (campaign)
      filters.push({
        trafficTouch: {
          is: { utmCampaign: { equals: campaign, mode: 'insensitive' } },
        },
      });
    if (dto.newClientsOnly) filters.push({ acquiredClient: { isNot: null } });
    return filters;
  }

  /** The stored touch of an online booking and whether the booking acquired its client. */
  async findTrafficDetails(bookingId: string): Promise<BookingTrafficDetails> {
    const booking = await this.db.booking.findUnique({
      where: { id: bookingId },
      select: { trafficTouch: true, acquiredClient: { select: { id: true } } },
    });
    return {
      touch: booking?.trafficTouch ?? null,
      isClientAcquisition: Boolean(booking?.acquiredClient),
    };
  }

  /** Touches of the given bookings, for the export; bookings without one are absent. */
  async findTrafficTouches(
    bookingIds: string[],
  ): Promise<Map<string, BookingTrafficTouch>> {
    const touches = new Map<string, BookingTrafficTouch>();
    for (let offset = 0; offset < bookingIds.length; offset += TOUCH_CHUNK) {
      const rows = await this.db.bookingTrafficTouch.findMany({
        where: {
          bookingId: { in: bookingIds.slice(offset, offset + TOUCH_CHUNK) },
        },
      });
      for (const row of rows) touches.set(row.bookingId, row);
    }
    return touches;
  }

  private requireTimezone(timezone: string | undefined): string {
    if (!timezone)
      throw new Error('Location timezone is required for calendar-day filters');
    return timezone;
  }

  private searchOrderBy(
    orderBy: BookingSearchOrderBy,
    direction: OrderDirection,
  ):
    | Prisma.BookingOrderByWithRelationInput
    | Prisma.BookingOrderByWithRelationInput[] {
    switch (orderBy) {
      case BookingSearchOrderBy.CLIENT_NAME:
        return [{ clientLastName: direction }, { clientFirstName: direction }];
      case BookingSearchOrderBy.SERVICE_TITLE:
        return { startAt: direction };
      case BookingSearchOrderBy.STAFF_NAME:
        return { startAt: direction };
      case BookingSearchOrderBy.STATUS:
        return { status: direction };
      case BookingSearchOrderBy.CHANNEL:
        return { channel: direction };
      case BookingSearchOrderBy.TRAFFIC_SOURCE:
        // Manual bookings without a source go last in both directions.
        return { trafficSource: { sort: direction, nulls: 'last' } };
      case BookingSearchOrderBy.CREATED_AT:
        return { createdAt: direction };
      case BookingSearchOrderBy.START_AT:
        return { startAt: direction };
      case BookingSearchOrderBy.PRICE:
        throw new Error('Price sort is applied in SQL');
      default: {
        const unexpected: never = orderBy;
        throw new Error(
          `Unhandled booking search order: ${String(unexpected)}`,
        );
      }
    }
  }

  private async searchByChargedPrice(
    where: Prisma.BookingWhereInput,
    dto: BookingSearchRequestDto,
    direction: OrderDirection,
  ): Promise<PaginatedResult<BookingWithItems>> {
    const [all, totalItems] = await this.db.$transaction([
      this.db.booking.findMany({ where, include: bookingWithItemsInclude }),
      this.db.booking.count({ where }),
    ]);
    const items = all
      .sort(this.chargedPriceOrder(direction))
      .slice((dto.page - 1) * dto.pageSize, dto.page * dto.pageSize);
    return { items, totalItems };
  }

  /**
   * The total is not a column, so the order is found in memory over ids and prices only; then
   * the page is read in full.
   */
  private async exportPageByChargedPrice(
    where: Prisma.BookingWhereInput,
    direction: OrderDirection,
    after: BookingWithItems | null,
    take: number,
  ): Promise<BookingWithItems[]> {
    const prices = await this.db.booking.findMany({
      where,
      select: {
        id: true,
        items: { select: { customPrice: true, chargedPrice: true } },
      },
    });
    const order = this.chargedPriceOrder(direction);
    const ids = prices
      .filter((booking) => !after || order(booking, after) > 0)
      .sort(order)
      .slice(0, take)
      .map((booking) => booking.id);
    if (!ids.length) return [];
    const rows = await this.db.booking.findMany({
      where: { id: { in: ids } },
      include: bookingWithItemsInclude,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /** By the charged total, then by id, both in `direction`. */
  private chargedPriceOrder(
    direction: OrderDirection,
  ): (a: BookingPrices, b: BookingPrices) => number {
    const multiplier = direction === OrderDirection.ASC ? 1 : -1;
    return (a, b) => {
      const priceOrder =
        this.bookingChargedTotal(a).comparedTo(this.bookingChargedTotal(b)) *
        multiplier;
      return priceOrder || a.id.localeCompare(b.id) * multiplier;
    };
  }

  private bookingChargedTotal(booking: BookingPrices): Prisma.Decimal {
    return booking.items.reduce(
      (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
      new Prisma.Decimal(0),
    );
  }
}

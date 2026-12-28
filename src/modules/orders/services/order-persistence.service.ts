import { Injectable, NotFoundException } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderReturnStatus,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { stableOrderBy } from '../../../shared/database/pagination/stable-order-by.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { parseSerialNumberQuery } from '../../../shared/utils/serial-number-query.js';
import { OrderPricingCalculator } from '../calculators/order-pricing.calculator.js';
import { orderInclude } from '../constants/order-include.constant.js';
import { OrderSearchRequestDto } from '../dto/order-search-request.dto.js';
import { OrderStatusCountsRequestDto } from '../dto/order-status-counts-request.dto.js';
import { OrderSearchOrderBy } from '../enums/order-search-order-by.enum.js';
import { OrderLineTitles } from '../interfaces/order-line-titles.interface.js';
import { OrderLineTitlesRefs } from '../interfaces/order-line-titles-refs.interface.js';
import { OrderStatusCount } from '../interfaces/order-status-count.interface.js';
import { BookingOrderProducts } from '../interfaces/booking-order-products.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { InventorySaleCost } from '../../inventory/interfaces/inventory-sale-cost.interface.js';
import { orderProductsNet } from '../rules/order-payment-due.rules.js';

const ORDER_STATUSES = [OrderStatus.ACTIVE, OrderStatus.VOIDED];

/** The money fields of a line and of a return line that the order totals sum. */
const TOTALS_MONEY_SELECT = {
  quantity: true,
  listUnitPrice: true,
  customUnitPrice: true,
  unitPrice: true,
  lineSubtotal: true,
  discountTotal: true,
  lineTotal: true,
} satisfies Prisma.OrderItemSelect & Prisma.OrderReturnItemSelect;

type TotalsMoney = Pick<
  Prisma.OrderItemGetPayload<object>,
  keyof typeof TOTALS_MONEY_SELECT
>;

/** A line as the totals read it: an order line, or the order as a caller already has it. */
type OrderTotalsLine = TotalsMoney & {
  status: OrderItemStatus;
  returnItems: (TotalsMoney & { return: { status: OrderReturnStatus } })[];
};

@Injectable()
export class OrderPersistenceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly compute: OrderPricingCalculator,
  ) {}

  async saleIdsOfBrand(brandId: string): Promise<string[]> {
    const rows = await this.db.order.findMany({
      where: {
        location: { ...ACTIVE_LOCATION_WHERE, brandId },
        bookingId: null,
        items: { some: { status: OrderItemStatus.CONFIRMED } },
      },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  findById(locationId: string, orderId: string): Promise<OrderWithItems> {
    return this.findExisting({ id: orderId, locationId });
  }

  /**
   * `timezone` is the location timezone. It is required only when the calendar-day filters
   * (`dateFrom`, `dateTo`) are set.
   */
  async search(
    locationId: string,
    dto: OrderSearchRequestDto,
    timezone?: string,
    unmarkedOrderIds?: readonly string[],
  ): Promise<PaginatedResult<OrderWithItems>> {
    const where = this.orderWhere(locationId, dto, timezone, unmarkedOrderIds);
    const direction = dto.orderDirection ?? OrderDirection.DESC;
    const args: Prisma.OrderFindManyArgs = {
      where,
      include: orderInclude,
      orderBy: stableOrderBy(
        { [dto.orderBy ?? OrderSearchOrderBy.OCCURRED_AT]: direction },
        direction,
      ),
    };
    args.skip = (dto.page - 1) * dto.pageSize;
    args.take = dto.pageSize;
    const [items, totalItems] = await this.db.$transaction([
      this.db.order.findMany(args),
      this.db.order.count({ where }),
    ]);
    return { items: items as OrderWithItems[], totalItems };
  }

  async getStatusCounts(
    locationId: string,
    dto: OrderStatusCountsRequestDto,
    timezone?: string,
    unmarkedOrderIds?: readonly string[],
  ): Promise<OrderStatusCount[]> {
    const rows = await this.db.order.groupBy({
      by: ['status'],
      where: this.orderWhere(locationId, dto, timezone, unmarkedOrderIds),
      _count: { _all: true },
    });
    const byStatus = new Map(rows.map((row) => [row.status, row._count._all]));
    return ORDER_STATUSES.map((status) => ({
      status,
      count: byStatus.get(status) ?? 0,
    }));
  }

  /**
   * A write of the orders module, run again as a whole on a deadlock (withTransactionRetry):
   * `operation` writes only to the database.
   */
  inTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withTransactionRetry('orders.write', () =>
      this.db.$transaction(operation, {
        maxWait: 5_000,
        timeout: 30_000,
      }),
    );
  }

  lockOrder(tx: Prisma.TransactionClient, orderId: string): Promise<unknown> {
    return tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE
    `);
  }

  /** Locks the visit order of a booking, if it has one, before it is read. */
  lockBookingOrder(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ): Promise<unknown> {
    return tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Order" WHERE "bookingId" = ${bookingId} FOR UPDATE
    `);
  }

  async incrementVersionIfCurrent(
    tx: Prisma.TransactionClient,
    orderId: string,
    version: number,
  ): Promise<boolean> {
    const result = await tx.order.updateMany({
      where: { id: orderId, version },
      data: { version: { increment: 1 } },
    });
    return result.count === 1;
  }

  async findInTransaction(
    tx: Prisma.TransactionClient,
    locationId: string,
    orderId: string,
  ): Promise<OrderWithItems> {
    const order = await tx.order.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: orderId, locationId },
      include: orderInclude,
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async findByBookingInTransaction(
    tx: Prisma.TransactionClient,
    locationId: string,
    bookingId: string,
  ): Promise<OrderWithItems> {
    const order = await tx.order.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, bookingId },
      include: orderInclude,
    });
    if (!order || order.locationId !== locationId) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  /** The visit order of a booking, or null when the booking has none yet. */
  async findForBookingInTransaction(
    tx: Prisma.TransactionClient,
    locationId: string,
    bookingId: string,
  ): Promise<OrderWithItems | null> {
    const order = await tx.order.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, bookingId },
      include: orderInclude,
    });
    return order && order.locationId === locationId ? order : null;
  }

  /** An order of any status, a visit order by its booking; null when unknown. */
  findAnyInTransaction(
    tx: Prisma.TransactionClient,
    ref: { orderId: string } | { bookingId: string },
  ): Promise<OrderWithItems | null> {
    return tx.order.findUnique({
      where: 'orderId' in ref ? { id: ref.orderId } : { bookingId: ref.bookingId },
      include: orderInclude,
    });
  }

  /** The booking of an order in the location (null for a sale). 404 for an unknown order. */
  async findBookingIdInTransaction(
    tx: Prisma.TransactionClient,
    locationId: string,
    orderId: string,
  ): Promise<string | null> {
    const order = await tx.order.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: orderId, locationId },
      select: { bookingId: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order.bookingId;
  }

  /** Visit order id, sold products and draft product count of each booking that has an order. */
  async productTotalsByBookings(
    bookingIds: readonly string[],
    client: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, BookingOrderProducts>> {
    const ids = [...new Set(bookingIds)];
    if (ids.length === 0) return new Map();
    const orders = await client.order.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, bookingId: { in: ids } },
      select: {
        id: true,
        bookingId: true,
        items: {
          where: {
            type: OrderItemType.PRODUCT,
            status: { in: [OrderItemStatus.CONFIRMED, OrderItemStatus.DRAFT] },
          },
          select: {
            type: true,
            status: true,
            lineTotal: true,
            returnItems: {
              select: { lineTotal: true, return: { select: { status: true } } },
            },
          },
        },
      },
    });
    const result = new Map<string, BookingOrderProducts>();
    for (const order of orders) {
      if (!order.bookingId) continue;
      result.set(order.bookingId, {
        orderId: order.id,
        productsNet: orderProductsNet(order),
        draftProductsCount: order.items.filter(
          (item) => item.status === OrderItemStatus.DRAFT,
        ).length,
      });
    }
    return result;
  }

  /**
   * Stores the totals of the order lines and returns the order. `options.order`: the order
   * as the caller already has it after its writes, so its lines are not read again.
   */
  async refreshTotals(
    tx: Prisma.TransactionClient,
    locationId: string,
    orderId: string,
    options: { incrementVersion?: boolean; order?: OrderWithItems } = {},
  ): Promise<OrderWithItems> {
    const lines =
      options.order?.items ?? (await this.totalsLines(tx, locationId, orderId));
    return tx.order.update({
      where: { id: orderId },
      data: this.totalsData(lines, options.incrementVersion),
      include: orderInclude,
    });
  }

  /**
   * Stores the totals of the order lines when the caller does not need the order back: only the
   * money of the lines is read, and nothing after the write.
   */
  async storeTotals(
    tx: Prisma.TransactionClient,
    locationId: string,
    orderId: string,
  ): Promise<void> {
    await tx.order.update({
      where: { id: orderId },
      data: this.totalsData(await this.totalsLines(tx, locationId, orderId)),
      select: { id: true },
    });
  }

  /** The money of the order lines and their posted returns, what the totals are made of. */
  private async totalsLines(
    tx: Prisma.TransactionClient,
    locationId: string,
    orderId: string,
  ): Promise<OrderTotalsLine[]> {
    const order = await tx.order.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: orderId, locationId },
      select: {
        items: {
          where: { status: { not: OrderItemStatus.REVERSED } },
          select: {
            ...TOTALS_MONEY_SELECT,
            status: true,
            returnItems: {
              where: { return: { status: OrderReturnStatus.POSTED } },
              select: {
                ...TOTALS_MONEY_SELECT,
                return: { select: { status: true } },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order.items;
  }

  private totalsData(
    lines: readonly OrderTotalsLine[],
    incrementVersion = true,
  ): Prisma.OrderUpdateInput {
    const totals = this.compute.totals(
      lines.flatMap((item) => {
        if (item.status === OrderItemStatus.REVERSED) return [];
        const saleLine = {
          listUnitPrice: item.listUnitPrice,
          listLineTotal: item.quantity.mul(item.listUnitPrice),
          customUnitPrice: item.customUnitPrice,
          unitPrice: item.unitPrice,
          lineSubtotal: item.lineSubtotal,
          discountTotal: item.discountTotal,
          lineTotal: item.lineTotal,
        };
        const returnLines = item.returnItems
          .filter(
            (returnItem) =>
              returnItem.return.status === OrderReturnStatus.POSTED,
          )
          .map((returnItem) => ({
            listUnitPrice: returnItem.listUnitPrice,
            listLineTotal: returnItem.quantity
              .mul(returnItem.listUnitPrice)
              .neg(),
            customUnitPrice: returnItem.customUnitPrice,
            unitPrice: returnItem.unitPrice,
            lineSubtotal: returnItem.lineSubtotal.neg(),
            discountTotal: returnItem.discountTotal.neg(),
            lineTotal: returnItem.lineTotal.neg(),
          }));
        return [saleLine, ...returnLines];
      }),
    );
    return {
      ...totals,
      ...(incrementVersion ? { version: { increment: 1 } } : {}),
    };
  }

  /** Cost snapshots of confirmed product lines, in one statement. */
  async writeCostSnapshots(
    tx: Prisma.TransactionClient,
    costs: readonly InventorySaleCost[],
  ): Promise<void> {
    if (costs.length === 0) return;
    const rows = costs.map(
      (cost) =>
        Prisma.sql`(${cost.orderItemId}, ${cost.unitCost}::numeric, ${cost.lineCost}::numeric)`,
    );
    await tx.$executeRaw(Prisma.sql`
      UPDATE "OrderItem" AS item
      SET "unitCostSnapshot" = cost."unitCost", "lineCostSnapshot" = cost."lineCost"
      FROM (VALUES ${Prisma.join(rows)}) AS cost("id", "unitCost", "lineCost")
      WHERE item."id" = cost."id"
    `);
  }

  private orderWhere(
    locationId: string,
    filter: {
      search?: string;
      status?: OrderStatus;
      orderId?: string;
      clientId?: string;
      bookingId?: string;
      from?: string;
      to?: string;
      dateFrom?: string;
      dateTo?: string;
    },
    timezone?: string,
    unmarkedOrderIds?: readonly string[],
  ): Prisma.OrderWhereInput {
    const where: Prisma.OrderWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
      id: unmarkedOrderIds
        ? { in: [...unmarkedOrderIds], equals: filter.orderId }
        : filter.orderId,
      status: filter.status,
      clientId: filter.clientId,
      bookingId: filter.bookingId,
      occurredAt:
        filter.from || filter.to
          ? {
              gte: filter.from ? new Date(filter.from) : undefined,
              lte: filter.to ? new Date(filter.to) : undefined,
            }
          : undefined,
    };
    if (filter.dateFrom || filter.dateTo) {
      if (!timezone)
        throw new Error(
          'Location timezone is required for calendar-day filters',
        );
      where.AND = [
        {
          occurredAt: TimeUtils.zonedDaysRange(
            filter.dateFrom,
            filter.dateTo,
            timezone,
          ),
        },
      ];
    }
    const search = filter.search?.trim();
    if (search) {
      const serialNumber = parseSerialNumberQuery(search);
      const terms = search.split(regularExpressions.whitespace).filter(Boolean);
      where.OR = [
        { clientName: { contains: search, mode: 'insensitive' } },
        { clientPhone: { contains: search } },
        {
          items: { some: { title: { contains: search, mode: 'insensitive' } } },
        },
        { items: { some: { sku: { contains: search, mode: 'insensitive' } } } },
        ...(serialNumber === null ? [] : [{ number: serialNumber }]),
      ];
      if (terms.length > 1) {
        where.OR.push({
          AND: terms.map((term) => ({
            clientName: { contains: term, mode: 'insensitive' as const },
          })),
        });
      }
    }
    return where;
  }

  /**
   * Titles of the confirmed lines of visit orders (by booking id) and sales (by order id), in line
   * order; an order without such lines is absent.
   */
  async lineTitles(refs: OrderLineTitlesRefs): Promise<OrderLineTitles> {
    const byBooking = new Map<string, string[]>();
    const byOrder = new Map<string, string[]>();
    if (!refs.bookingIds.length && !refs.orderIds.length) return { byBooking, byOrder };
    const orders = await this.db.order.findMany({
      where: {
        OR: [
          ...(refs.bookingIds.length ? [{ bookingId: { in: [...refs.bookingIds] } }] : []),
          ...(refs.orderIds.length ? [{ id: { in: [...refs.orderIds] } }] : []),
        ],
      },
      select: {
        id: true,
        bookingId: true,
        items: {
          where: { status: OrderItemStatus.CONFIRMED },
          select: { title: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    for (const order of orders) {
      const titles = order.items.map((item) => item.title);
      if (!titles.length) continue;
      if (order.bookingId) byBooking.set(order.bookingId, titles);
      byOrder.set(order.id, titles);
    }
    return { byBooking, byOrder };
  }

  private async findExisting(
    where: Prisma.OrderWhereInput,
  ): Promise<OrderWithItems> {
    const order = await this.db.order.findFirst({
      where: { ...where, location: ACTIVE_LOCATION_WHERE },
      include: orderInclude,
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }
}

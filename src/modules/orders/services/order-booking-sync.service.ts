import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { BookingVisitsService } from '../../bookings/visits/services/booking-visits.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { OrderUpdated } from '../events/order.events.js';
import { OrderPricingCalculator } from '../calculators/order-pricing.calculator.js';
import { orderInclude } from '../constants/order-include.constant.js';
import { OrderProductItemDto } from '../dto/order-product-item.dto.js';
import { DraftProductsAdded } from '../interfaces/draft-products-added.interface.js';
import { OrderPriceAdjustmentData } from '../interfaces/order-price-adjustment-data.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import {
  orderLineAdjustments,
  sameAdjustments,
} from '../rules/order-price-adjustment.rules.js';
import { draftAdditionChanges } from '../utils/draft-addition-changes.js';
import { orderItemSnapshot } from '../utils/order-item-snapshot.js';
import { OrderDraftService } from './order-draft.service.js';
import { OrderPersistenceService } from './order-persistence.service.js';
import { OrderProductPricingService } from './order-product-pricing.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';

@Injectable()
export class OrderBookingSyncService {
  constructor(
    private readonly locations: LocationService,
    private readonly compute: OrderPricingCalculator,
    private readonly drafts: OrderDraftService,
    private readonly persistence: OrderPersistenceService,
    private readonly publisher: DomainEventPublisher,
    private readonly visits: BookingVisitsService,
    private readonly productPricing: OrderProductPricingService,
  ) {}

  /**
   * The order of a visit follows the visit (docs/refactoring-plan.md, D13): a completed visit has
   * its services confirmed at its prices, any other visit has none; a cancelled or deleted visit
   * loses its draft products. Runs under the order lock (B20) in the caller's transaction; the
   * caller holds the booking lock. Returns the removed draft lines, for the journal of the change.
   */
  async syncForBooking(
    tx: Prisma.TransactionClient,
    booking: BookingWithItems,
    actor: AuditActor,
  ): Promise<Record<string, unknown>[]> {
    if (booking.status === BookingStatus.COMPLETED && !booking.deletedAt) {
      await this.syncCompletedBooking(booking, actor, tx);
      return [];
    }
    await this.persistence.lockBookingOrder(tx, booking.id);
    const order = await tx.order.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, bookingId: booking.id },
      include: orderInclude,
    });
    if (!order || order.locationId !== booking.locationId) return [];
    const confirmedServices = order.items.filter(
      (item) =>
        item.type === OrderItemType.SERVICE &&
        item.status === OrderItemStatus.CONFIRMED,
    );
    const closed =
      !!booking.deletedAt || booking.status === BookingStatus.CANCELLED;
    const draftProducts = closed
      ? order.items.filter(
          (item) =>
            item.type === OrderItemType.PRODUCT &&
            item.status === OrderItemStatus.DRAFT,
        )
      : [];
    if (confirmedServices.length === 0 && draftProducts.length === 0) return [];
    if (confirmedServices.length > 0)
      await tx.orderItem.updateMany({
        where: { id: { in: confirmedServices.map((item) => item.id) } },
        data: { status: OrderItemStatus.REVERSED },
      });
    if (draftProducts.length > 0)
      await tx.orderItem.deleteMany({
        where: {
          id: { in: draftProducts.map((item) => item.id) },
          status: OrderItemStatus.DRAFT,
        },
      });
    await this.persistence.refreshTotals(tx, booking.locationId, order.id);
    return draftProducts.map((item) => ({
      orderItemId: item.id,
      ...orderItemSnapshot(item),
    }));
  }

  /** Moves the booking's active order to the booking's current client. */
  async syncBookingClient(
    booking: BookingWithItems,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.order.updateMany({
      where: { bookingId: booking.id, status: OrderStatus.ACTIVE },
      data: {
        clientId: booking.clientId,
        clientName: this.clientName(
          booking.clientFirstName,
          booking.clientLastName,
        ),
        clientPhone: booking.clientPhone,
      },
    });
  }

  private async syncCompletedBooking(
    booking: BookingWithItems,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<OrderWithItems> {
    await this.persistence.lockBookingOrder(tx, booking.id);
    const existing = await tx.order.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, bookingId: booking.id },
      include: orderInclude,
    });
    const order = existing
      ? await this.updateExistingBookingOrderForSync(existing, booking, tx)
      : await this.createBookingOrderForSync(booking, actor, tx);

    const confirmedByBookingItem = new Map<string, OrderWithItems['items']>();
    for (const item of order.items) {
      if (
        item.type !== OrderItemType.SERVICE ||
        item.status !== OrderItemStatus.CONFIRMED ||
        !item.bookingItemId
      ) {
        continue;
      }
      confirmedByBookingItem.set(item.bookingItemId, [
        ...(confirmedByBookingItem.get(item.bookingItemId) ?? []),
        item,
      ]);
    }

    const bookingLayers = await this.visits.priceAdjustmentsByItem(
      tx,
      booking.items.map((item) => item.id),
    );
    const storedLayers = await this.orderLineAdjustments(
      tx,
      [...confirmedByBookingItem.values()].flat().map((row) => row.id),
    );

    for (const item of booking.items) {
      const confirmedAt = new Date();
      const data = this.completedBookingServiceItemData(item, confirmedAt);
      const layers = orderLineAdjustments(
        bookingLayers.get(item.id) ?? [],
        item.customPrice,
      );
      const existing = confirmedByBookingItem.get(item.id) ?? [];
      const current = existing.find(
        (row) =>
          this.matchesCompletedBookingServiceItem(row, data) &&
          sameAdjustments(storedLayers.get(row.id) ?? [], layers),
      );
      const stale = current
        ? existing.filter((row) => row.id !== current.id)
        : existing;

      if (stale.length > 0) {
        await tx.orderItem.updateMany({
          where: { id: { in: stale.map((row) => row.id) } },
          data: { status: OrderItemStatus.REVERSED },
        });
      }
      if (!current) {
        await tx.orderItem.create({
          data: {
            ...data,
            orderId: order.id,
            priceAdjustments: { create: layers },
          },
        });
      }
    }

    return this.persistence.refreshTotals(tx, booking.locationId, order.id);
  }

  /** Stored price layers of order lines by line id, in layer order. */
  private async orderLineAdjustments(
    tx: Prisma.TransactionClient,
    orderItemIds: readonly string[],
  ): Promise<Map<string, OrderPriceAdjustmentData[]>> {
    const byLine = new Map<string, OrderPriceAdjustmentData[]>();
    if (orderItemIds.length === 0) return byLine;
    const rows = await tx.orderItemPriceAdjustment.findMany({
      where: { orderItemId: { in: [...orderItemIds] } },
      orderBy: [{ orderItemId: 'asc' }, { sortOrder: 'asc' }],
    });
    for (const { orderItemId, id: _id, ...layer } of rows)
      byLine.set(orderItemId, [...(byLine.get(orderItemId) ?? []), layer]);
    return byLine;
  }

  async addDraftProductToBookingOrder(
    booking: BookingWithItems,
    dto: OrderProductItemDto,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
    canOverridePrice = false,
  ): Promise<DraftProductsAdded> {
    return this.addDraftProductsToBookingOrder(
      booking,
      [dto],
      actor,
      tx,
      canOverridePrice,
    );
  }

  /**
   * Adds draft products in the caller's transaction. The ORDER_UPDATED entry is returned,
   * not emitted: the caller publishes it after commit (publishDraftProductsAdded), so a
   * rolled-back booking write leaves no history.
   */
  async addDraftProductsToBookingOrder(
    booking: BookingWithItems,
    items: OrderProductItemDto[],
    actor: AuditActor,
    tx: Prisma.TransactionClient,
    canOverridePrice = false,
  ): Promise<DraftProductsAdded> {
    const location = await this.locations.findById(booking.locationId);
    const order = await this.ensureBookingOrder(
      booking,
      actor,
      tx,
      location.currency,
    );
    await this.persistence.lockOrder(tx, order.id);
    const locked = await this.persistence.findInTransaction(
      tx,
      booking.locationId,
      order.id,
    );
    this.assertActive(locked.status);
    const resolved = await this.drafts.resolveProductItemAdditions(
      booking.locationId,
      locked,
      items,
      actor,
      tx,
      canOverridePrice,
    );
    for (const item of resolved.updated) {
      await tx.orderItem.update({
        where: { id: item.id },
        data: item.after,
      });
    }
    if (resolved.created.length > 0) {
      await tx.orderItem.createMany({
        data: resolved.created.map((item) => ({
          orderId: locked.id,
          ...item,
        })),
      });
    }
    // Products of a visit are priced in the context of the booking.
    await this.productPricing.repriceDrafts(
      tx,
      booking.locationId,
      locked.id,
      this.drafts.requestChoices(items),
    );
    const updated = await this.persistence.refreshTotals(
      tx,
      booking.locationId,
      locked.id,
    );
    return {
      order: updated,
      brandId: location.brandId,
      auditPayload: {
        totalAmount: updated.totalAmount.toFixed(2),
        currency: updated.currency,
        itemChanges: draftAdditionChanges(resolved, updated),
      },
    };
  }

  /**
   * Prices the draft products of the visit order again after a booking write that may change
   * their context: start, client, promo code, services. Nothing to do without drafts.
   */
  async repriceBookingDrafts(
    booking: Pick<BookingWithItems, 'id' | 'locationId'>,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const order = await tx.order.findUnique({
      where: { bookingId: booking.id },
      select: {
        id: true,
        locationId: true,
        status: true,
        items: {
          where: {
            type: OrderItemType.PRODUCT,
            status: OrderItemStatus.DRAFT,
          },
          select: { id: true },
        },
      },
    });
    if (
      !order ||
      order.locationId !== booking.locationId ||
      order.status !== OrderStatus.ACTIVE ||
      order.items.length === 0
    )
      return;
    await this.persistence.lockOrder(tx, order.id);
    const repriced = await this.productPricing.repriceDrafts(
      tx,
      booking.locationId,
      order.id,
    );
    if (repriced.repricedIds.length > 0)
      await this.persistence.refreshTotals(tx, booking.locationId, order.id);
  }

  /** ORDER_UPDATED of draft products added to a visit order, in the transaction of the change. */
  async publishDraftProductsAdded(
    tx: Prisma.TransactionClient,
    added: DraftProductsAdded,
    actor: AuditActor,
  ): Promise<void> {
    await this.publishUpdated(
      tx,
      added.brandId,
      added.order.locationId,
      added.order.id,
      actor,
      added.auditPayload,
    );
  }

  /**
   * The visit order of a booking, created when missing, locked FOR UPDATE and read again.
   * The caller holds the booking lock.
   */
  async lockBookingOrder(
    booking: BookingWithItems,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<OrderWithItems> {
    const order = await this.ensureBookingOrder(booking, actor, tx);
    await this.persistence.lockOrder(tx, order.id);
    const locked = await this.persistence.findInTransaction(
      tx,
      booking.locationId,
      order.id,
    );
    this.assertActive(locked.status);
    return locked;
  }

  private async publishUpdated(
    tx: Prisma.TransactionClient,
    brandId: string,
    locationId: string,
    orderId: string,
    actor: AuditActor,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.publisher.publish(tx, OrderUpdated, {
      brandId,
      locationId,
      actor,
      subject: { type: AuditEntity.ORDER, id: orderId },
      data: { orderId },
      audit: {
        entityType: AuditEntity.ORDER,
        entityId: orderId,
        eventType: AuditEvent.ORDER_UPDATED,
        actionType: AuditActionType.MODIFY,
        payload,
      },
    });
  }

  private async updateExistingBookingOrderForSync(
    order: OrderWithItems,
    booking: BookingWithItems,
    tx: Prisma.TransactionClient,
  ): Promise<OrderWithItems> {
    if (order.locationId !== booking.locationId) {
      throw new NotFoundException('Order not found');
    }
    this.assertActive(order.status);
    await tx.order.update({
      where: { id: order.id },
      data: {
        clientId: booking.clientId,
        clientName: this.clientName(
          booking.clientFirstName,
          booking.clientLastName,
        ),
        clientPhone: booking.clientPhone,
        occurredAt: booking.endAt,
      },
      include: orderInclude,
    });
    return order;
  }

  private async createBookingOrderForSync(
    booking: BookingWithItems,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<OrderWithItems> {
    const location = await this.locations.findById(booking.locationId);
    return tx.order.create({
      data: {
        locationId: booking.locationId,
        bookingId: booking.id,
        clientId: booking.clientId,
        clientName: this.clientName(
          booking.clientFirstName,
          booking.clientLastName,
        ),
        clientPhone: booking.clientPhone,
        currency: location.currency,
        occurredAt: booking.endAt,
        createdById: actor.id ?? null,
        createdByName: actor.name,
      },
      include: orderInclude,
    });
  }

  private completedBookingServiceItemData(
    item: BookingWithItems['items'][number],
    confirmedAt: Date,
  ): Prisma.OrderItemUncheckedCreateWithoutOrderInput {
    // The line keeps the booking's price layers: list price, then its discount, so that
    // lineTotal = customPrice ?? chargedPrice, what payments and payroll read.
    const price = this.compute.priceLine(
      new Prisma.Decimal(1),
      item.listPrice,
      item.customPrice,
      item.discountTotal,
    );
    return {
      type: OrderItemType.SERVICE,
      bookingItemId: item.id,
      status: OrderItemStatus.CONFIRMED,
      catalogItemId: item.serviceId,
      title: item.serviceTitle,
      quantity: new Prisma.Decimal(1),
      baseUnitPrice: item.basePrice,
      listUnitPrice: price.listUnitPrice,
      customUnitPrice: price.customUnitPrice,
      unitPrice: price.unitPrice,
      lineSubtotal: price.lineSubtotal,
      discountTotal: price.discountTotal,
      lineTotal: price.lineTotal,
      sellerStaffId: item.staffId,
      sellerName: item.staffName,
      confirmedAt,
      occurredAt: item.endAt,
    };
  }

  private matchesCompletedBookingServiceItem(
    existing: OrderWithItems['items'][number],
    expected: Prisma.OrderItemUncheckedCreateWithoutOrderInput,
  ): boolean {
    return (
      existing.bookingItemId === expected.bookingItemId &&
      existing.catalogItemId === expected.catalogItemId &&
      existing.title === expected.title &&
      this.decimalEquals(existing.quantity, expected.quantity) &&
      this.decimalEquals(existing.baseUnitPrice, expected.baseUnitPrice) &&
      this.decimalEquals(existing.listUnitPrice, expected.listUnitPrice) &&
      this.decimalEqualsNullable(
        existing.customUnitPrice,
        expected.customUnitPrice,
      ) &&
      this.decimalEquals(existing.unitPrice, expected.unitPrice) &&
      this.decimalEquals(existing.lineSubtotal, expected.lineSubtotal) &&
      this.decimalEquals(existing.discountTotal, expected.discountTotal) &&
      this.decimalEquals(existing.lineTotal, expected.lineTotal) &&
      existing.sellerStaffId === expected.sellerStaffId &&
      existing.sellerName === expected.sellerName &&
      this.dateEquals(existing.occurredAt, expected.occurredAt)
    );
  }

  private decimalEquals(left: Prisma.Decimal, right: unknown): boolean {
    return right !== undefined && left.equals(String(right));
  }

  private decimalEqualsNullable(
    left: Prisma.Decimal | null,
    right: unknown,
  ): boolean {
    if (left === null || right == null) return left === null && right == null;
    return left.equals(String(right));
  }

  private dateEquals(
    left: Date | null,
    right: Date | string | null | undefined,
  ): boolean {
    if (left === null || right == null) return left === null && right == null;
    return left.getTime() === new Date(right).getTime();
  }

  private async ensureBookingOrder(
    booking: BookingWithItems,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
    currency?: string,
  ): Promise<OrderWithItems> {
    const orderCurrency =
      currency ?? (await this.locations.findById(booking.locationId)).currency;
    await tx.order.upsert({
      where: { bookingId: booking.id },
      update: {
        clientId: booking.clientId,
        clientName: this.clientName(
          booking.clientFirstName,
          booking.clientLastName,
        ),
        clientPhone: booking.clientPhone,
      },
      create: {
        locationId: booking.locationId,
        bookingId: booking.id,
        clientId: booking.clientId,
        clientName: this.clientName(
          booking.clientFirstName,
          booking.clientLastName,
        ),
        clientPhone: booking.clientPhone,
        currency: orderCurrency,
        occurredAt: booking.endAt,
        createdById: actor.id ?? null,
        createdByName: actor.name,
      },
    });
    return this.persistence.findByBookingInTransaction(
      tx,
      booking.locationId,
      booking.id,
    );
  }

  private assertActive(status: OrderStatus): void {
    if (status !== OrderStatus.ACTIVE) {
      throw new AppException(ErrorCode.ORDER_NOT_ACTIVE, HttpStatus.CONFLICT);
    }
  }

  private clientName(firstName: string, lastName: string): string {
    return `${firstName} ${lastName}`.trim();
  }
}

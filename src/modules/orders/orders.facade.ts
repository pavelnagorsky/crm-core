import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { actionNow } from '../../shared/time/action-clock.js';
import { AuditActionType } from '../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../audit/enums/audit-event.enum.js';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { BookingWithItems } from '../bookings/interfaces/booking-with-items.interface.js';
import { InventorySaleOptions } from '../inventory/interfaces/inventory-sale-options.interface.js';
import { PriceAnalyticsItem } from '../pricing/interfaces/price-analytics-item.interface.js';
import { PriceAnalyticsQuery } from '../pricing/interfaces/price-analytics-query.interface.js';
import { ProductPriceQuote } from '../pricing/interfaces/product-price-quote.interface.js';
import { PricingSession } from '../pricing/session/pricing-session.js';
import { OrderProductItemDto } from './dto/order-product-item.dto.js';
import { OrderItemsConfirmed } from './events/order.events.js';
import { BookingOrderProducts } from './interfaces/booking-order-products.interface.js';
import { DraftProductsAdded } from './interfaces/draft-products-added.interface.js';
import { OrderLineTitles } from './interfaces/order-line-titles.interface.js';
import { OrderLineTitlesRefs } from './interfaces/order-line-titles-refs.interface.js';
import { OrderPurchaseLines } from './interfaces/order-purchase-lines.interface.js';
import { OrderSoldLines } from './interfaces/order-sold-lines.interface.js';
import { OrderTransition } from './interfaces/order-transition.interface.js';
import { OrderWithItems } from './interfaces/order-with-items.interface.js';
import { PurchaseCostAccess } from './interfaces/purchase-cost-access.interface.js';
import { VisitProductsPricing } from './interfaces/visit-products-pricing.interface.js';
import { orderProductsNet } from './rules/order-payment-due.rules.js';
import { orderPurchaseLines } from './rules/order-purchase-lines.rules.js';
import { orderSoldLines } from './rules/order-sold-lines.rules.js';
import { OrderBookingSyncService } from './services/order-booking-sync.service.js';
import { OrderEvents } from './services/order-events.service.js';
import { OrderPersistenceService } from './services/order-persistence.service.js';
import { OrderPriceAnalyticsService } from './services/order-price-analytics.service.js';
import { OrderPricingPreviewService } from './services/order-pricing-preview.service.js';
import { OrderProductPricingService } from './services/order-product-pricing.service.js';
import { OrderProductTransitionService } from './services/order-product-transition.service.js';

/**
 * What other modules ask of orders: the order of a visit (bookings), sold lines (payroll),
 * locked sales (loyalty), price analytics. The orders controller uses the services directly.
 */
@Injectable()
export class OrdersFacade {
  constructor(
    private readonly bookingSync: OrderBookingSyncService,
    private readonly persistence: OrderPersistenceService,
    private readonly transitions: OrderProductTransitionService,
    private readonly events: OrderEvents,
    private readonly pricingPreview: OrderPricingPreviewService,
    private readonly productPricing: OrderProductPricingService,
    private readonly priceAnalytics: OrderPriceAnalyticsService,
  ) {}

  syncBookingClient(
    booking: BookingWithItems,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    return this.bookingSync.syncBookingClient(booking, tx);
  }

  /**
   * The order of a visit follows the visit: services confirmed while it is completed, reversed
   * otherwise, draft products removed when it is cancelled or deleted. Under the order lock in the
   * caller's transaction; the caller holds the booking lock. Returns the removed draft lines.
   */
  syncForBooking(
    tx: Prisma.TransactionClient,
    booking: BookingWithItems,
    actor: AuditActor,
  ): Promise<Record<string, unknown>[]> {
    return this.bookingSync.syncForBooking(tx, booking, actor);
  }

  /**
   * The lines sellers earn from (products, certificates, abonements) of an order of any status, a
   * visit order by its booking, in the caller's transaction; null when there is no such order.
   * For the payroll sync.
   */
  async soldLines(
    tx: Prisma.TransactionClient,
    ref: { orderId: string } | { bookingId: string },
  ): Promise<OrderSoldLines | null> {
    const order = await this.persistence.findAnyInTransaction(tx, ref);
    return order ? orderSoldLines(order) : null;
  }

  /**
   * The confirmed lines of an order of any status, a visit order by its booking, in the caller's
   * transaction; null when there is no such order. For the bonus purchases.
   */
  async purchaseLines(
    tx: Prisma.TransactionClient,
    ref: { orderId: string } | { bookingId: string },
  ): Promise<OrderPurchaseLines | null> {
    const order = await this.persistence.findAnyInTransaction(tx, ref);
    return order ? orderPurchaseLines(order) : null;
  }

  /** Titles of the confirmed lines of visit orders and sales: the bonus journal shows what was bought. */
  lineTitles(refs: OrderLineTitlesRefs): Promise<OrderLineTitles> {
    return this.persistence.lineTitles(refs);
  }

  addDraftProductsToBookingOrder(
    booking: BookingWithItems,
    items: OrderProductItemDto[],
    actor: AuditActor,
    tx: Prisma.TransactionClient,
    canOverridePrice = false,
  ): Promise<DraftProductsAdded> {
    return this.bookingSync.addDraftProductsToBookingOrder(
      booking,
      items,
      actor,
      tx,
      canOverridePrice,
    );
  }

  /** ORDER_UPDATED of draft products added to a visit order, in the transaction of the change. */
  publishDraftProductsAdded(
    tx: Prisma.TransactionClient,
    added: DraftProductsAdded,
    actor: AuditActor,
  ): Promise<void> {
    return this.bookingSync.publishDraftProductsAdded(tx, added, actor);
  }

  /**
   * The visit order of a booking, created when missing and locked FOR UPDATE. The caller
   * holds the booking lock (lock order: payment key, limited promotions, booking, order).
   */
  lockBookingOrder(
    booking: BookingWithItems,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<OrderWithItems> {
    return this.bookingSync.lockBookingOrder(booking, actor, tx);
  }

  /**
   * A sale order (no visit) locked FOR UPDATE in the caller's transaction, for a money action
   * on it such as a refund (lock order: payment key, order, journal). 404 for an unknown order.
   */
  async lockSaleOrder(
    tx: Prisma.TransactionClient,
    locationId: string,
    orderId: string,
  ): Promise<OrderWithItems> {
    await this.persistence.lockOrder(tx, orderId);
    return this.persistence.findInTransaction(tx, locationId, orderId);
  }

  /** The visit order of a booking, or null. */
  findBookingOrder(
    booking: Pick<BookingWithItems, 'id' | 'locationId'>,
    tx: Prisma.TransactionClient,
  ): Promise<OrderWithItems | null> {
    return this.persistence.findForBookingInTransaction(
      tx,
      booking.locationId,
      booking.id,
    );
  }

  /**
   * Confirms draft product lines of a locked visit order: stock and cost like a group
   * confirmation. The lines are priced again with fresh data and must add up to
   * `expectedProductTotal` (409 PRICE_CHANGED). 404 ORDER_ITEM_NOT_FOUND, 409
   * ORDER_ITEM_NOT_DRAFT, ORDER_PRODUCT_NOT_SELLABLE, ORDER_SELLER_INVALID,
   * INVENTORY_INSUFFICIENT_STOCK { lines } unless `stock.adjustMissingStock`.
   */
  async confirmBookingProducts(
    order: OrderWithItems,
    orderItemIds: string[],
    expectedProductTotal: Prisma.Decimal,
    tx: Prisma.TransactionClient,
    occurredAt = actionNow(),
    stock: InventorySaleOptions = {},
  ): Promise<OrderTransition> {
    if (orderItemIds.length === 0) return { order, changed: false };
    return this.transitions.confirmProductItemsInTransaction(
      tx,
      order,
      orderItemIds,
      { expectedTotal: expectedProductTotal },
      occurredAt,
      stock,
    );
  }

  /**
   * Prices the draft products of a visit order again after a booking write that changes
   * their context (start, client, promo code, services). The caller holds the booking lock.
   */
  repriceBookingDrafts(
    booking: Pick<BookingWithItems, 'id' | 'locationId'>,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    return this.bookingSync.repriceBookingDrafts(booking, tx);
  }

  /** Order history entry of product lines confirmed with a visit, in the transaction of the change. */
  async recordProductsConfirmed(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    orderItemIds: string[],
    actor: AuditActor,
    repricedItemIds: string[] = [],
  ): Promise<void> {
    if (orderItemIds.length === 0) return;
    await this.events.publish(tx, OrderItemsConfirmed, {
      order,
      actor,
      audit: {
        eventType: AuditEvent.ORDER_ITEM_CONFIRMED,
        actionType: AuditActionType.ACTION,
        payload: {
          orderItemIds,
          repricedItemIds,
          totalAmount: order.totalAmount.toFixed(2),
          currency: order.currency,
        },
      },
    });
  }

  /** Sold products of an order: confirmed product lines minus posted returns. */
  productsNet(order: OrderWithItems): Prisma.Decimal {
    return orderProductsNet(order);
  }

  /**
   * Visit order id, sold products (`productsNet`) and draft product count of each booking
   * that has an order.
   */
  productTotalsByBookings(
    bookingIds: readonly string[],
    client?: Prisma.TransactionClient,
  ): Promise<Map<string, BookingOrderProducts>> {
    return this.persistence.productTotalsByBookings(bookingIds, client);
  }

  /**
   * New product lines of a visit priced in the visit `pricing` prices (booking window,
   * booking creation). Nothing is stored.
   */
  priceVisitProducts(
    pricing: PricingSession,
    visit: { bookingId: string | null; servicesListTotal: Prisma.Decimal },
    items: OrderProductItemDto[],
    access: PurchaseCostAccess,
  ): Promise<VisitProductsPricing> {
    return this.pricingPreview.priceVisitProducts(
      pricing,
      visit,
      items,
      access,
    );
  }

  /**
   * Draft products of a booking's visit order priced in the visit a booking edit is about to
   * write (`pricing` prices it). Nothing is stored; null without drafts.
   */
  quoteVisitDrafts(
    pricing: PricingSession,
    bookingId: string,
    servicesListTotal: Prisma.Decimal,
  ): Promise<ProductPriceQuote | null> {
    return this.productPricing.quoteVisitDrafts(
      pricing,
      pricing.locationId,
      bookingId,
      servicesListTotal,
    );
  }

  /**
   * Product lines of the discounts and surcharges report: CONFIRMED lines of ACTIVE orders
   * confirmed in [from, to), split into regular price, surcharges, discounts and what was
   * received, net of posted returns; fully returned lines are left out.
   */
  getPriceAnalyticsItems(
    locationId: string,
    query: PriceAnalyticsQuery,
  ): Promise<PriceAnalyticsItem[]> {
    return this.priceAnalytics.items(locationId, query);
  }

  /** Confirmed sales of the brand without a visit. */
  saleIdsOfBrand(brandId: string): Promise<string[]> {
    return this.persistence.saleIdsOfBrand(brandId);
  }

  /** How many product lines the report loader would select (before returns and reasons). */
  countPriceAnalyticsCandidates(
    locationId: string,
    query: PriceAnalyticsQuery,
  ): Promise<number> {
    return this.priceAnalytics.countCandidates(locationId, query);
  }
}

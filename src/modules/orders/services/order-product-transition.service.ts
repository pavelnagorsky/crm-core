import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderOperationType,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { createHash } from 'crypto';
import { actionNow } from '../../../shared/time/action-clock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { InventorySaleLine } from '../../inventory/interfaces/inventory-sale-line.interface.js';
import { InventorySaleOptions } from '../../inventory/interfaces/inventory-sale-options.interface.js';
import { InventoryFacade } from '../../inventory/inventory.facade.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { ProductsService } from '../../products/services/products.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { orderInclude } from '../constants/order-include.constant.js';
import { ConfirmOrderItemsDto } from '../dto/confirm-order-items.dto.js';
import { ConfirmationPricing } from '../interfaces/confirmation-pricing.interface.js';
import { OrderTransition } from '../interfaces/order-transition.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { NESTED_PAYMENT_KEY_PREFIX } from '../../payments/constants/payment.constants.js';
import { paymentIntent } from '../../payments/rules/payment-request-hash.js';
import { OrderItemsConfirmed, OrderVoided } from '../events/order.events.js';
import { IdempotentOperation } from './idempotent-operation.service.js';
import { OrderEvents } from './order-events.service.js';
import { OrderPaymentService } from './order-payment.service.js';
import { OrderPersistenceService } from './order-persistence.service.js';
import { stockOptions } from '../rules/stock-options.rules.js';
import { OrderProductPricingService } from './order-product-pricing.service.js';

@Injectable()
export class OrderProductTransitionService {
  constructor(
    private readonly products: ProductsService,
    private readonly inventory: InventoryFacade,
    private readonly staff: StaffService,
    private readonly persistence: OrderPersistenceService,
    private readonly orderPayments: OrderPaymentService,
    private readonly productPricing: OrderProductPricingService,
    private readonly loyalty: LoyaltyFacade,
    private readonly events: OrderEvents,
    private readonly idempotency: IdempotentOperation,
  ) {}

  /**
   * `canAdjustStock`: the user may correct stock (inventory:write), so `adjustMissingStock`
   * receives what the stock lacks; otherwise a shortfall is 409 INVENTORY_INSUFFICIENT_STOCK.
   */
  async confirmItems(
    locationId: string,
    orderId: string,
    dto: ConfirmOrderItemsDto,
    actor: AuditActor,
    canAdjustStock = false,
  ): Promise<OrderTransition> {
    this.assertUniqueOrderItemIds(dto.itemIds);
    const idempotencyKey = dto.idempotencyKey;
    if (!idempotencyKey) {
      throw new BadRequestException(
        'idempotencyKey is required for group confirmation',
      );
    }
    const requestHash = this.confirmItemsRequestHash(locationId, orderId, dto);
    const now = actionNow();
    const paymentRequest = dto.payment
      ? await this.orderPayments.prepareRequest(locationId, dto.payment, now)
      : null;
    return this.persistence.inTransaction((tx) =>
      this.idempotency.run(
        tx,
        {
          locationId,
          idempotencyKey,
          type: OrderOperationType.CONFIRM_PRODUCT_ITEMS,
          requestHash,
        },
        async () => {
          // Lock order: the key, the limited promotions, then the order (a booking edit takes
          // the last two before the booking and its order).
          await this.productPricing.lockLimits(tx, locationId);
          await this.persistence.lockOrder(tx, orderId);
          const locked = await this.persistence.findInTransaction(
            tx,
            locationId,
            orderId,
          );
          // A visit order is paid through its booking: refuse before any effect.
          if (paymentRequest) this.orderPayments.assertSale(locked);
          const transition = await this.confirmProductItemsInTransaction(
            tx,
            locked,
            dto.itemIds,
            { expectedTotal: new Prisma.Decimal(dto.expectedTotal) },
            now,
            stockOptions(dto.adjustMissingStock, canAdjustStock, actor),
          );
          const payment = paymentRequest
            ? await this.orderPayments.recordInLockedSale(
                tx,
                transition.order,
                paymentRequest,
                NESTED_PAYMENT_KEY_PREFIX.CONFIRM + idempotencyKey,
                requestHash,
                actor,
                now,
              )
            : null;
          if (transition.changed)
            await this.events.publish(tx, OrderItemsConfirmed, {
              order: transition.order,
              actor,
              audit: {
                eventType: AuditEvent.ORDER_ITEM_CONFIRMED,
                actionType: AuditActionType.ACTION,
                payload: {
                  orderItemIds: dto.itemIds,
                  repricedItemIds: transition.repricedItemIds ?? [],
                  totalAmount: transition.order.totalAmount.toFixed(2),
                  currency: transition.order.currency,
                },
              },
            });
          const paymentOperationId = payment?.operation.id ?? null;
          return {
            value: { ...transition, paymentOperationId },
            orderId,
            ref: { paymentOperationId },
          };
        },
        async (replayTx, storedOrderId, ref) => ({
          order: await this.persistence.findInTransaction(
            replayTx,
            locationId,
            storedOrderId,
          ),
          changed: false,
          paymentOperationId: ref.paymentOperationId ?? null,
        }),
      ),
    );
  }

  async void(
    locationId: string,
    orderId: string,
    reason: string | undefined,
    actor: AuditActor,
    payrollNote: string | null = null,
  ): Promise<OrderTransition> {
    if (!reason) {
      throw new AppException(
        ErrorCode.ORDER_VOID_REASON_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.persistence.inTransaction(async (tx) => {
      await this.persistence.lockOrder(tx, orderId);
      const order = await this.persistence.findInTransaction(
        tx,
        locationId,
        orderId,
      );
      if (order.status === OrderStatus.VOIDED) {
        return { order, changed: false };
      }
      this.assertActive(order.status);
      this.assertStandaloneOrder(order);
      await this.orderPayments.assertNothingPaid(tx, orderId);
      const voidedAt = actionNow();
      // Its certificates and abonements must be untouched (409 CERTIFICATE_ALREADY_USED or
      // ABONEMENT_ALREADY_USED { accountIds }). Bookings take the future visits off a voided
      // abonement on `loyalty.abonement-voided`.
      await this.loyalty.voidForSale(tx, {
        orderId,
        reason,
        occurredAt: voidedAt,
        actor,
      });
      await this.inventory.reverse(tx, orderId, undefined, voidedAt);
      await tx.orderItem.updateMany({
        where: {
          orderId,
          status: { not: OrderItemStatus.REVERSED },
        },
        data: { status: OrderItemStatus.REVERSED },
      });
      const voided = await tx.order.update({
        where: { id: orderId },
        data: {
          status: OrderStatus.VOIDED,
          version: { increment: 1 },
          voidedAt,
          voidReason: reason,
        },
        include: orderInclude,
      });
      await this.events.publish(tx, OrderVoided, {
        order: voided,
        actor,
        data: { payrollNote },
        audit: {
          eventType: AuditEvent.ORDER_VOIDED,
          actionType: AuditActionType.ACTION,
          payload: {
            totalAmount: voided.totalAmount.toFixed(2),
            currency: voided.currency,
            reason: voided.voidReason,
          },
        },
      });
      return { order: voided, changed: true };
    });
  }

  /**
   * Confirms draft product lines of an order read and locked by the caller: fresh prices
   * that must add up to `pricing.expectedTotal` (409 PRICE_CHANGED), stock and cost, totals.
   * One heavy read of the order (the caller's) and one write that returns it.
   */
  async confirmProductItemsInTransaction(
    tx: Prisma.TransactionClient,
    draft: OrderWithItems,
    orderItemIds: string[],
    pricing: ConfirmationPricing,
    occurredAt = actionNow(),
    stock: InventorySaleOptions = {},
  ): Promise<OrderTransition> {
    this.assertActive(draft.status);
    const pendingIds = this.pendingProductItems(draft, orderItemIds).map(
      (item) => item.id,
    );
    if (pendingIds.length === 0) return { order: draft, changed: false };
    // The price is fixed now: fresh prices under the locks of the limited promotions.
    const priced = await this.productPricing.priceForConfirmation(
      tx,
      draft,
      pendingIds,
      pricing.expectedTotal,
      pricing,
    );
    const pending = this.pendingProductItems(priced.order, pendingIds);
    const saleLines = await this.resolveSaleLines(draft.locationId, pending, tx);
    const costs = await this.inventory.postSale(
      draft.locationId,
      draft.id,
      occurredAt,
      saleLines,
      tx,
      stock,
    );
    await this.persistence.writeCostSnapshots(
      tx,
      costs.filter((cost) => cost.unitCost !== null),
    );
    const confirmedIds = new Set(pendingIds);
    await tx.orderItem.updateMany({
      where: { id: { in: pendingIds } },
      data: {
        status: OrderItemStatus.CONFIRMED,
        confirmedAt: occurredAt,
        occurredAt,
      },
    });
    // The confirmed lines carry fresh prices: the order totals follow them.
    const confirmed = await this.persistence.refreshTotals(
      tx,
      draft.locationId,
      draft.id,
      {
        order: {
          ...priced.order,
          items: priced.order.items.map((item) =>
            confirmedIds.has(item.id)
              ? { ...item, status: OrderItemStatus.CONFIRMED }
              : item,
          ),
        },
      },
    );
    return {
      order: confirmed,
      changed: true,
      repricedItemIds: priced.repricedItemIds,
    };
  }

  private pendingProductItems(
    order: OrderWithItems,
    orderItemIds: string[],
  ): OrderWithItems['items'] {
    const targetIds = new Set(orderItemIds);
    const items = order.items.filter((row) => targetIds.has(row.id));
    if (items.length !== targetIds.size) {
      throw new AppException(
        ErrorCode.ORDER_ITEM_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    for (const item of items) {
      if (
        item.status !== OrderItemStatus.DRAFT ||
        item.type !== OrderItemType.PRODUCT ||
        !item.catalogItemId
      ) {
        throw new AppException(
          ErrorCode.ORDER_ITEM_NOT_DRAFT,
          HttpStatus.CONFLICT,
        );
      }
    }
    return items;
  }

  private async resolveSaleLines(
    locationId: string,
    pending: OrderWithItems['items'],
    tx: Prisma.TransactionClient,
  ): Promise<InventorySaleLine[]> {
    const productIds = [...new Set(pending.map((item) => item.catalogItemId!))];
    const products = await this.products.resolveForSale(
      locationId,
      productIds,
      tx,
    );
    if (products.length !== productIds.length) {
      throw new AppException(
        ErrorCode.ORDER_PRODUCT_NOT_SELLABLE,
        HttpStatus.CONFLICT,
      );
    }
    const sellerIds = [
      ...new Set(
        pending.flatMap((item) =>
          item.sellerStaffId ? [item.sellerStaffId] : [],
        ),
      ),
    ];
    const sellers = await this.staff.resolveForProductSale(
      locationId,
      sellerIds,
      tx,
    );
    if (sellers.length !== sellerIds.length) {
      throw new AppException(
        ErrorCode.ORDER_SELLER_INVALID,
        HttpStatus.CONFLICT,
      );
    }
    const byProduct = new Map(products.map((row) => [row.productId, row]));
    return pending.map((item) => {
      const product = byProduct.get(item.catalogItemId!)!;
      return {
        orderItemId: item.id,
        productLocationId: product.id,
        productId: product.productId,
        productName: item.title,
        productSku: item.sku,
        productUnit: product.product.unit,
        quantity: item.quantity.toString(),
        trackInventory: product.trackInventory,
      };
    });
  }

  private assertUniqueOrderItemIds(orderItemIds: string[]): void {
    if (new Set(orderItemIds).size === orderItemIds.length) return;
    throw new AppException(
      ErrorCode.ORDER_DUPLICATE_ITEM,
      HttpStatus.BAD_REQUEST,
    );
  }

  private confirmItemsRequestHash(
    locationId: string,
    orderId: string,
    dto: ConfirmOrderItemsDto,
  ): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          locationId,
          orderId,
          itemIds: [...dto.itemIds].sort(),
          expectedTotal: new Prisma.Decimal(dto.expectedTotal).toFixed(2),
          payment: dto.payment ? paymentIntent(dto.payment) : null,
        }),
      )
      .digest('hex');
  }

  private assertActive(status: OrderStatus): void {
    if (status !== OrderStatus.ACTIVE) {
      throw new AppException(ErrorCode.ORDER_NOT_ACTIVE, HttpStatus.CONFLICT);
    }
  }

  private assertStandaloneOrder(order: OrderWithItems): void {
    if (order.bookingId) {
      throw new AppException(
        ErrorCode.ORDER_LINKED_BOOKING_VOID_NOT_ALLOWED,
        HttpStatus.CONFLICT,
      );
    }
  }
}


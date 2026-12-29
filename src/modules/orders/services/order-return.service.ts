import { HttpStatus, Injectable } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderOperationType,
  OrderReturnStatus,
  Prisma,
  ProductUnit,
} from '@prisma/client';
import { createHash } from 'crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { actionNow } from '../../../shared/time/action-clock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { InventoryFacade } from '../../inventory/inventory.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { OrderItemsReturned } from '../events/order.events.js';
import { CreateOrderReturnItemDto } from '../dto/create-order-return-item.dto.js';
import { CreateOrderReturnDto } from '../dto/create-order-return.dto.js';
import { OrderReturnPreview } from '../interfaces/order-return-preview.interface.js';
import { ResolvedReturnLine } from '../interfaces/resolved-return-line.interface.js';
import { allocateReturn } from '../rules/order-return-allocation.rules.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { OrderStateRules } from '../rules/order-state.rules.js';
import { NESTED_PAYMENT_KEY_PREFIX } from '../../payments/constants/payment.constants.js';
import { PaymentChange } from '../../payments/interfaces/payment-change.interface.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';
import { BonusReturnPreviewFacade } from '../../loyalty-bonuses/returns/bonus-return-preview.facade.js';
import { assertPaymentDate } from '../../payments/rules/payment-occurred-at.rules.js';
import { untrackedRefundSplit } from '../../payments/rules/refund-split.rules.js';
import { isMoneyTracked } from '../../payments/rules/payment-tracking.rules.js';
import { LockedOrder } from '../interfaces/locked-order.interface.js';
import { OrderReturnResult } from '../interfaces/order-return-result.interface.js';
import {
  lockedOrderAmountDue,
  returnRefundAmount,
} from '../rules/order-payment-due.rules.js';
import { IdempotentOperation } from './idempotent-operation.service.js';
import { OrderEvents } from './order-events.service.js';
import { OrderLockService } from './order-lock.service.js';
import { OrderPersistenceService } from './order-persistence.service.js';

@Injectable()
export class OrderReturnService {
  constructor(
    private readonly inventory: InventoryFacade,
    private readonly persistence: OrderPersistenceService,
    private readonly stateAssertions: OrderStateRules,
    private readonly locations: LocationService,
    private readonly events: OrderEvents,
    private readonly payments: PaymentsFacade,
    private readonly locks: OrderLockService,
    private readonly idempotency: IdempotentOperation,
    private readonly bonusReturns: BonusReturnPreviewFacade,
    private readonly db: DatabaseService,
  ) {}

  async create(
    locationId: string,
    orderId: string,
    dto: CreateOrderReturnDto,
    actor: AuditActor,
  ): Promise<OrderReturnResult> {
    const idempotencyKey = dto.idempotencyKey;
    const reason = dto.reason;
    const requestHash = this.requestHash(orderId, dto);
    const location = await this.locations.findById(locationId);

    return this.persistence.inTransaction(() =>
      this.idempotency.run(
        {
          locationId,
          idempotencyKey,
          type: OrderOperationType.RETURN,
          requestHash,
        },
        async () => {
          // After the key: booking first, then the order, the lock order of every order write.
          const { order, visit } = await this.locks.lockOrderWithVisit(
            locationId,
            orderId,
          );
          this.stateAssertions.assertActive(order.status);
          const occurredAt = dto.occurredAt
            ? new Date(dto.occurredAt)
            : actionNow();
          if (occurredAt.getTime() > actionNow().getTime()) {
            throw new AppException(
              ErrorCode.ORDER_FUTURE_DATE,
              HttpStatus.BAD_REQUEST,
            );
          }
          const returnItems = this.resolveReturnItems(order, dto.items);
          const orderReturn = await this.db.orderReturn.create({
            data: {
              locationId,
              orderId,
              reason,
              occurredAt,
              createdAt: actionNow(),
              idempotencyKey,
              requestHash,
              createdById: actor.id ?? null,
              createdByName: actor.name,
              items: { create: returnItems },
            },
            include: { items: true },
          });

          await this.inventory.reverse(
            orderId,
            orderReturn.items.map((item) => ({
              orderItemId: item.orderItemId,
              quantity: item.quantity,
              orderReturnItemId: item.id,
            })),
            occurredAt,
          );

          const updated = await this.persistence.refreshTotals(
            locationId,
            orderId,
          );
          // One fact, one history row: the lines went back and the totals changed.
          await this.events.publish(OrderItemsReturned, {
            order: updated,
            brandId: location.brandId,
            actor,
            data: { payrollNote: dto.payrollNote?.trim() || null },
            audit: {
              eventType: AuditEvent.ORDER_ITEM_REVERSED,
              actionType: AuditActionType.ACTION,
              payload: {
                orderReturnId: orderReturn.id,
                reason,
                totalAmount: updated.totalAmount.toFixed(2),
                currency: updated.currency,
                itemChanges: {
                  added: [],
                  removed: [],
                  changed: orderReturn.items.map((item) => ({
                    orderItemId: item.orderItemId,
                    returnedQuantity: item.quantity.toFixed(3),
                    returnedTotal: item.lineTotal.toFixed(2),
                  })),
                },
              },
            },
          });
          const refund = await this.refundWithReturn(
            { order: updated, visit },
            orderReturn,
            dto.idempotencyKey,
            requestHash,
            actor,
          );
          const refundOperationId = refund?.operation.id ?? null;
          return {
            value: { order: updated, refundOperationId },
            orderId,
            ref: {
              orderReturnId: orderReturn.id,
              paymentOperationId: refundOperationId,
            },
          };
        },
        async (storedOrderId, ref) => ({
          order: await this.persistence.findInTransaction(
            locationId,
            storedOrderId,
          ),
          refundOperationId: ref.paymentOperationId ?? null,
        }),
      ),
    );
  }

  /**
   * What a return of these quantities would give back, by the same allocation and refund rules
   * as create. Writes nothing; the visit and the order are locked like a return, so the
   * numbers are those the return would take now.
   */
  async preview(
    locationId: string,
    orderId: string,
    items: readonly CreateOrderReturnItemDto[],
  ): Promise<OrderReturnPreview> {
    return this.persistence.inTransaction(async () => {
      const locked = await this.locks.lockOrderWithVisit(locationId, orderId);
      this.stateAssertions.assertActive(locked.order.status);
      const lines = this.resolveReturnItems(locked.order, items);
      const totalAmount = lines.reduce(
        (sum, line) => sum.plus(line.lineTotal),
        new Prisma.Decimal(0),
      );
      // Every sale is paid: the whole return goes back; the marks say how much of it and how.
      const refundAmount = totalAmount;
      const marked = returnRefundAmount(
        await this.payments.paidAmount(orderId),
        lockedOrderAmountDue(locked).minus(totalAmount),
        totalAmount,
      );
      const split = refundAmount.gt(0)
        ? await this.payments.refundSplit(orderId, marked)
        : null;
      const whole = split && {
        ...split,
        unmarked: refundAmount.minus(
          split.parts.reduce(
            (sum, part) => sum.plus(part.amount),
            new Prisma.Decimal(0),
          ),
        ),
      };
      const tracked = isMoneyTracked(
        await this.locations.getPaymentTracking(locationId),
      );
      const refundSplit =
        whole && !tracked ? untrackedRefundSplit(whole) : whole;
      const refunded = (methods: readonly PaymentMethod[]) =>
        (split?.parts ?? [])
          .filter((part) => methods.includes(part.method))
          .reduce((sum, part) => sum.plus(part.amount), new Prisma.Decimal(0));
      const bonus = await this.bonusReturns.preview({
        bookingId: locked.order.bookingId,
        orderId,
        productsAmount: totalAmount,
        accountRefund: refunded([
          PaymentMethod.CERTIFICATE,
          PaymentMethod.BONUS,
        ]),
        bonusRefund: refunded([PaymentMethod.BONUS]),
      });
      return {
        items: lines.map((line) => ({
          orderItemId: line.orderItemId,
          quantity: line.quantity,
          lineSubtotal: line.lineSubtotal,
          discountTotal: line.discountTotal,
          lineTotal: line.lineTotal,
        })),
        totalAmount,
        refundAmount,
        refundSplit,
        bonus,
      };
    });
  }

  /**
   * Money goes back together with the goods: the return total, dated like the return (every
   * sale is paid). The journal gets only what the payment marks brought beyond the amount due
   * after the return (`returnRefundAmount`), split by how the order was paid (certificates,
   * then card, then cash); the rest goes back unmarked, with no record. Example: 60 with 30
   * marked by card, 50 returned (10 due) - 20 to the card, 30 unmarked. Null when nothing is
   * journaled.
   */
  private async refundWithReturn(
    locked: LockedOrder,
    orderReturn: Prisma.OrderReturnGetPayload<{ include: { items: true } }>,
    idempotencyKey: string,
    requestHash: string,
    actor: AuditActor,
  ): Promise<PaymentChange | null> {
    const { order } = locked;
    const returnTotal = orderReturn.items.reduce(
      (sum, item) => sum.plus(item.lineTotal),
      new Prisma.Decimal(0),
    );
    const amount = returnRefundAmount(
      await this.payments.paidAmount(order.id),
      lockedOrderAmountDue(locked),
      returnTotal,
    );
    if (amount.lte(0)) return null;
    // The same bounds as any payment date.
    assertPaymentDate(orderReturn.occurredAt, actionNow());
    return this.payments.refundMarked({
      locationId: order.locationId,
      orderId: order.id,
      bookingId: order.bookingId,
      currency: order.currency,
      amount,
      occurredAt: orderReturn.occurredAt,
      reason: orderReturn.reason,
      idempotencyKey: NESTED_PAYMENT_KEY_PREFIX.RETURN + idempotencyKey,
      requestHash,
      orderReturnId: orderReturn.id,
      actor,
    });
  }

  private resolveReturnItems(
    order: OrderWithItems,
    items: readonly CreateOrderReturnItemDto[],
  ): ResolvedReturnLine[] {
    const ids = items.map((item) => item.orderItemId);
    if (new Set(ids).size !== ids.length) {
      throw new AppException(
        ErrorCode.ORDER_DUPLICATE_ITEM,
        HttpStatus.BAD_REQUEST,
      );
    }
    return items.map((dtoItem) => {
      const orderItem = order.items.find(
        (item) => item.id === dtoItem.orderItemId,
      );
      if (!orderItem) {
        throw new AppException(
          ErrorCode.ORDER_ITEM_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      }
      // A sold certificate is cancelled by voiding it (docs/loyalty-stage1-api.md), the money
      // of an abonement comes back with its «Вернуть» (docs/loyalty-stage3-api.md, section 3).
      if (
        orderItem.type === OrderItemType.CERTIFICATE ||
        orderItem.type === OrderItemType.ABONEMENT
      )
        throw new AppException(
          ErrorCode.ORDER_ITEM_NOT_RETURNABLE,
          HttpStatus.CONFLICT,
        );
      if (
        orderItem.status !== OrderItemStatus.CONFIRMED ||
        orderItem.type !== OrderItemType.PRODUCT
      ) {
        throw new AppException(
          ErrorCode.ORDER_STATUS_INVALID,
          HttpStatus.CONFLICT,
        );
      }
      const quantity = new Prisma.Decimal(dtoItem.quantity);
      if (quantity.lte(0)) {
        throw new AppException(
          ErrorCode.ORDER_QUANTITY_INVALID,
          HttpStatus.BAD_REQUEST,
        );
      }
      this.assertQuantityMatchesUnit(quantity, orderItem.unit);
      const returnedQuantity = orderItem.returnItems
        .filter((item) => item.return.status === OrderReturnStatus.POSTED)
        .reduce((sum, item) => sum.plus(item.quantity), new Prisma.Decimal(0));
      const remainingQuantity = orderItem.quantity.minus(returnedQuantity);
      if (quantity.gt(remainingQuantity)) {
        throw new AppException(
          ErrorCode.ORDER_RETURN_QUANTITY_EXCEEDS_REMAINING,
          HttpStatus.BAD_REQUEST,
        );
      }
      const allocation = allocateReturn(orderItem, quantity);
      return {
        orderItemId: orderItem.id,
        productLocationId: orderItem.productLocationId,
        productId: orderItem.catalogItemId,
        categoryId: orderItem.categoryId,
        title: orderItem.title,
        sku: orderItem.sku,
        unit: orderItem.unit,
        quantity,
        listUnitPrice: orderItem.listUnitPrice,
        customUnitPrice: orderItem.customUnitPrice,
        unitPrice: orderItem.unitPrice,
        lineSubtotal: allocation.lineSubtotal,
        discountTotal: allocation.discountTotal,
        lineTotal: allocation.lineTotal,
        unitCostSnapshot: orderItem.unitCostSnapshot,
        lineCostSnapshot: allocation.lineCostSnapshot,
        sellerStaffId: orderItem.sellerStaffId,
        sellerName: orderItem.sellerName,
      };
    });
  }

  private assertQuantityMatchesUnit(
    quantity: Prisma.Decimal,
    unit: ProductUnit | null,
  ): void {
    if (unit !== ProductUnit.PIECE || quantity.isInteger()) return;
    throw new AppException(
      ErrorCode.ORDER_QUANTITY_MUST_BE_WHOLE,
      HttpStatus.BAD_REQUEST,
    );
  }

  private requestHash(orderId: string, dto: CreateOrderReturnDto): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          orderId,
          reason: dto.reason,
          occurredAt: dto.occurredAt ?? null,
          items: dto.items
            .map((item) => ({
              orderItemId: item.orderItemId,
              quantity: item.quantity,
            }))
            .sort((left, right) =>
              left.orderItemId.localeCompare(right.orderItemId),
            ),
        }),
      )
      .digest('hex');
  }
}

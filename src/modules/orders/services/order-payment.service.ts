import { HttpStatus, Injectable } from '@nestjs/common';
import { OrderOperationType, Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { PaymentInputDto } from '../../payments/dto/payment-input.dto.js';
import { RefundInputDto } from '../../payments/dto/refund-input.dto.js';
import { PaymentChange } from '../../payments/interfaces/payment-change.interface.js';
import { PaymentIntentInput } from '../../payments/interfaces/payment-intent-input.interface.js';
import { PaymentRequest } from '../../payments/interfaces/payment-request.interface.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import {
  defaultSalePaymentDate,
  resolvePaymentDate,
} from '../../payments/rules/payment-occurred-at.rules.js';
import {
  paymentRequestHash,
  refundRequestHash,
} from '../../payments/rules/payment-request-hash.js';
import { paymentRequest } from '../../payments/rules/payment-request.rules.js';
import { assertPaymentAllowedByTracking } from '../../payments/rules/payment-tracking.rules.js';
import { OrderOperationOutcome } from '../interfaces/order-operation-outcome.interface.js';
import { OrderOperationRef } from '../interfaces/order-operation-ref.interface.js';
import { OrderPaymentResult } from '../interfaces/order-payment-result.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import {
  certificateEligibleBase,
  orderAmountDue,
} from '../rules/order-payment-due.rules.js';
import { OrderStateRules } from '../rules/order-state.rules.js';
import { IdempotentOperation } from './idempotent-operation.service.js';
import { OrderLockService } from './order-lock.service.js';
import { OrderPersistenceService } from './order-persistence.service.js';

/** The result of a payment or refund and the id a retry returns. */
function paymentOutcome(
  orderId: string,
  operationId: string,
): OrderOperationOutcome<OrderPaymentResult> {
  return {
    value: { operationId },
    orderId,
    ref: { paymentOperationId: operationId },
  };
}

/** A retry: the operation of the first request, without effects. */
async function replayedPayment(
  _tx: Prisma.TransactionClient,
  _orderId: string,
  ref: OrderOperationRef,
): Promise<OrderPaymentResult> {
  // Every PAYMENT and REFUND operation stores the id of its journal operation.
  if (!ref.paymentOperationId)
    throw new AppException(
      ErrorCode.INTERNAL_ERROR,
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  return { operationId: ref.paymentOperationId };
}

/** Payments and refunds through the order endpoints; corrections are in OrderPaymentCorrectionService. */
@Injectable()
export class OrderPaymentService {
  constructor(
    private readonly locations: LocationService,
    private readonly persistence: OrderPersistenceService,
    private readonly payments: PaymentsFacade,
    private readonly stateAssertions: OrderStateRules,
    private readonly locks: OrderLockService,
    private readonly idempotency: IdempotentOperation,
  ) {}

  /**
   * Validates a payment before any lock: split shape, certificates, expectations, explicit
   * date and payment tracking (only certificates without it, else 409 PAYMENT_TRACKING_DISABLED).
   * Returns the request with the date in UTC.
   */
  async prepareRequest(
    locationId: string,
    details: PaymentIntentInput,
    now: Date,
  ): Promise<PaymentRequest> {
    const request = paymentRequest(
      details,
      await this.explicitPaymentDate(locationId, details.occurredAt, now),
    );
    // Fails fast before any lock; PaymentsFacade.record checks again under the locks.
    assertPaymentAllowedByTracking(
      await this.locations.getPaymentTracking(locationId),
      request,
    );
    return request;
  }

  /** Records or replaces the payment of a sale. A visit order is paid through its booking. */
  async recordSalePayment(
    locationId: string,
    orderId: string,
    dto: PaymentInputDto,
    actor: AuditActor,
  ): Promise<OrderPaymentResult> {
    const now = new Date();
    const request = await this.prepareRequest(locationId, dto, now);
    const requestHash = paymentRequestHash({ orderId }, dto);
    return this.persistence.inTransaction((tx) =>
      this.idempotency.run(
        tx,
        {
          locationId,
          idempotencyKey: dto.idempotencyKey,
          type: OrderOperationType.PAYMENT,
          requestHash,
        },
        async () => {
          // After the order key: the key may not hold a payment of another action.
          await this.payments.lockUnusedKey(tx, locationId, dto.idempotencyKey);
          await this.persistence.lockOrder(tx, orderId);
          const order = await this.persistence.findInTransaction(
            tx,
            locationId,
            orderId,
          );
          const change = await this.recordInLockedSale(
            tx,
            order,
            request,
            dto.idempotencyKey,
            requestHash,
            actor,
            now,
          );
          return paymentOutcome(orderId, change.operation.id);
        },
        replayedPayment,
      ),
    );
  }

  /**
   * Payment of a locked sale inside another keyed order operation (immediate sale, group
   * confirmation): the parent key guards retries, so no key lock or replay check here.
   */
  async recordInLockedSale(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    request: PaymentRequest,
    idempotencyKey: string,
    requestHash: string,
    actor: AuditActor,
    now: Date,
  ): Promise<PaymentChange> {
    this.assertSale(order);
    this.stateAssertions.assertActive(order.status);
    const { timezone } = await this.locations.getLocale(order.locationId);
    return this.payments.record(tx, {
      locationId: order.locationId,
      orderId: order.id,
      bookingId: null,
      clientId: order.clientId,
      currency: order.currency,
      amountDue: orderAmountDue(order),
      eligibleBase: certificateEligibleBase(order, null),
      request,
      defaultOccurredAt: defaultSalePaymentDate(
        order.occurredAt,
        now,
        timezone,
      ),
      idempotencyKey,
      requestHash,
      actor,
      canReplace: true,
    });
  }

  /** 409 ORDER_PAYMENT_VIA_BOOKING for a visit order: its amount due depends on the booking. */
  assertSale(order: Pick<OrderWithItems, 'bookingId'>): void {
    if (order.bookingId)
      throw new AppException(
        ErrorCode.ORDER_PAYMENT_VIA_BOOKING,
        HttpStatus.CONFLICT,
      );
  }

  /** Gives money back for any order, visit orders included. */
  async refund(
    locationId: string,
    orderId: string,
    dto: RefundInputDto,
    actor: AuditActor,
  ): Promise<OrderPaymentResult> {
    const now = new Date();
    const occurredAt =
      (await this.explicitPaymentDate(locationId, dto.occurredAt, now)) ?? now;
    const requestHash = refundRequestHash(orderId, dto);
    return this.persistence.inTransaction((tx) =>
      this.idempotency.run(
        tx,
        {
          locationId,
          idempotencyKey: dto.idempotencyKey,
          type: OrderOperationType.REFUND,
          requestHash,
        },
        async () => {
          await this.payments.lockUnusedKey(tx, locationId, dto.idempotencyKey);
          const { order } = await this.locks.lockOrderWithVisit(
            tx,
            locationId,
            orderId,
          );
          const change = await this.payments.refund(tx, {
            locationId,
            orderId,
            bookingId: order.bookingId,
            currency: order.currency,
            method: dto.method,
            accountId: dto.accountId ?? null,
            amount: MoneyUtils.decimal(dto.amount),
            occurredAt,
            reason: dto.reason || null,
            idempotencyKey: dto.idempotencyKey,
            requestHash,
            orderReturnId: null,
            actor,
          });
          return paymentOutcome(orderId, change.operation.id);
        },
        replayedPayment,
      ),
    );
  }

  /** 409 ORDER_HAS_PAYMENTS while money of the order is on record. The order is locked. */
  async assertNothingPaid(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<void> {
    if ((await this.payments.paidAmount(tx, orderId)).gt(0))
      throw new AppException(ErrorCode.ORDER_HAS_PAYMENTS, HttpStatus.CONFLICT);
  }

  /** An explicit payment date in UTC from the location wall time; null without one. */
  private async explicitPaymentDate(
    locationId: string,
    local: string | null | undefined,
    now: Date,
  ): Promise<Date | null> {
    if (!local) return null;
    const { timezone } = await this.locations.getLocale(locationId);
    return resolvePaymentDate(local, timezone, now);
  }
}

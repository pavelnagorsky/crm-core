import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditActionType } from '../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../audit/enums/audit-event.enum.js';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { DomainEventType } from '../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../location/services/location.service.js';
import { PaymentChangeKind } from './enums/payment-change-kind.enum.js';
import {
  PaymentRecorded,
  PaymentRefunded,
  PaymentReplaced,
  PaymentVoided,
} from './events/payment.events.js';
import { PaymentEventData } from './interfaces/payment-event-data.interface.js';
import { OrderPaymentTotals } from './interfaces/order-payment-totals.interface.js';
import { PaymentChange } from './interfaces/payment-change.interface.js';
import { PaymentCommand } from './interfaces/payment-command.interface.js';
import { PaymentOperationWithPayments } from './interfaces/payment-operation-with-payments.interface.js';
import { RefundCommand } from './interfaces/refund-command.interface.js';
import { RefundSplitPreview } from './interfaces/refund-split-preview.interface.js';
import { UndoPaymentCommand } from './interfaces/undo-payment-command.interface.js';
import { VoidPaymentCommand } from './interfaces/void-payment-command.interface.js';
import { PaymentLedgerService } from './services/payment-ledger.service.js';
import { PaymentReadService } from './services/payment-read.service.js';
import { paymentAuditPayload } from './rules/payment-audit.rules.js';
import { assertPaymentAllowedByTracking } from './rules/payment-tracking.rules.js';

const AUDIT_EVENT_BY_CHANGE: Record<PaymentChangeKind, AuditEvent> = {
  [PaymentChangeKind.RECORDED]: AuditEvent.PAYMENT_RECORDED,
  [PaymentChangeKind.REPLACED]: AuditEvent.PAYMENT_REPLACED,
  [PaymentChangeKind.VOIDED]: AuditEvent.PAYMENT_VOIDED,
  [PaymentChangeKind.REFUNDED]: AuditEvent.PAYMENT_REFUNDED,
};

const DOMAIN_EVENT_BY_CHANGE: Record<
  PaymentChangeKind,
  DomainEventType<PaymentEventData>
> = {
  [PaymentChangeKind.RECORDED]: PaymentRecorded,
  [PaymentChangeKind.REPLACED]: PaymentReplaced,
  [PaymentChangeKind.VOIDED]: PaymentVoided,
  [PaymentChangeKind.REFUNDED]: PaymentRefunded,
};

/**
 * Money journal of orders. An order id is an opaque reference here; the caller passes the
 * currency and the amount due. Write methods take the caller's transaction and require the
 * caller to hold the order lock. Lock order: payment key, booking, order, journal. Every write
 * publishes its payment event, with the order history entry, in the caller's transaction.
 */
@Injectable()
export class PaymentsFacade {
  constructor(
    private readonly ledger: PaymentLedgerService,
    private readonly reads: PaymentReadService,
    private readonly locations: LocationService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /**
   * First step of a keyed payment action: locks the key and returns the operation of an
   * earlier identical request (a retry), which skips the action. Another request with the
   * key: 409 PAYMENT_IDEMPOTENCY_CONFLICT.
   */
  async lockKeyForReplay(
    tx: Prisma.TransactionClient,
    locationId: string,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<PaymentOperationWithPayments | null> {
    await this.ledger.lockKey(tx, locationId, idempotencyKey);
    return this.ledger.findReplay(tx, locationId, idempotencyKey, requestHash);
  }

  /**
   * First step of a payment whose retries another key guards (a new booking, a keyed order
   * operation): locks the key, which no earlier payment may have used (409
   * PAYMENT_IDEMPOTENCY_CONFLICT).
   */
  async lockUnusedKey(
    tx: Prisma.TransactionClient,
    locationId: string,
    idempotencyKey: string,
  ): Promise<void> {
    await this.ledger.lockKey(tx, locationId, idempotencyKey);
    await this.ledger.assertKeyUnused(tx, locationId, idempotencyKey);
  }

  findOperation(
    tx: Prisma.TransactionClient,
    locationId: string,
    orderId: string,
    operationId: string,
  ): Promise<PaymentOperationWithPayments | null> {
    return this.ledger.findOperation(tx, locationId, orderId, operationId);
  }

  /**
   * The single entry of new payments. When the location does not track payments only
   * certificates are written (assertPaymentAllowedByTracking: 409 PAYMENT_TRACKING_DISABLED for
   * a payment without them), which rolls the caller's whole write back. Refunds, voids and
   * undos stay allowed: they fix money already on record.
   */
  async record(
    tx: Prisma.TransactionClient,
    command: PaymentCommand,
  ): Promise<PaymentChange> {
    const tracking = await this.locations.getPaymentTracking(
      command.locationId,
      tx,
    );
    assertPaymentAllowedByTracking(tracking, command.request);
    const { brandId } = await this.locations.findById(command.locationId, tx);
    const change = await this.ledger.record(tx, command, { brandId });
    await this.publishChange(tx, change, command.actor, command.bookingId);
    return change;
  }

  async refund(
    tx: Prisma.TransactionClient,
    command: RefundCommand,
  ): Promise<PaymentChange> {
    const change = await this.ledger.refund(tx, command);
    await this.publishChange(tx, change, command.actor, command.bookingId);
    return change;
  }

  /**
   * The journal side of a refund the domain caps (a return, a certificate void, an abonement
   * refund): only the part marks cover is recorded, the rest goes back unmarked. Null when no
   * mark covers any of it.
   */
  async refundMarked(
    tx: Prisma.TransactionClient,
    command: RefundCommand,
  ): Promise<PaymentChange | null> {
    const change = await this.ledger.refundMarked(tx, command);
    if (change)
      await this.publishChange(tx, change, command.actor, command.bookingId);
    return change;
  }

  async void(
    tx: Prisma.TransactionClient,
    command: VoidPaymentCommand,
    currency: string,
  ): Promise<PaymentChange | null> {
    const change = await this.ledger.void(tx, command, currency);
    if (change)
      await this.publishChange(tx, change, command.actor, command.bookingId);
    return change;
  }

  /** Undo of a first payment by its author within minutes. Null when nothing is active. */
  async undo(
    tx: Prisma.TransactionClient,
    command: UndoPaymentCommand,
    currency: string,
  ): Promise<PaymentChange | null> {
    const change = await this.ledger.undo(tx, command, currency);
    if (change)
      await this.publishChange(tx, change, command.actor, command.bookingId);
    return change;
  }

  paidAmount(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<Prisma.Decimal> {
    return this.ledger.paidAmount(tx, orderId);
  }

  hasOperations(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<boolean> {
    return this.ledger.hasOperations(tx, orderId);
  }

  /** How a refund of `amount` would go back now (`refundSplit`), with the certificate codes. */
  refundSplit(
    orderId: string,
    amount: Prisma.Decimal,
    client?: Prisma.TransactionClient,
  ): Promise<RefundSplitPreview> {
    return this.reads.refundSplit(orderId, amount, client);
  }

  totalsByOrders(
    orderIds: readonly string[],
    client?: Prisma.TransactionClient,
  ): Promise<Map<string, OrderPaymentTotals>> {
    return this.reads.totalsByOrders(orderIds, client);
  }

  /** The payment event with the order history entry of a journal write, in the transaction of the write. */
  private async publishChange(
    tx: Prisma.TransactionClient,
    change: PaymentChange,
    actor: AuditActor,
    bookingId: string | null,
  ): Promise<void> {
    await this.publisher.publish(tx, DOMAIN_EVENT_BY_CHANGE[change.kind], {
      locationId: change.locationId,
      actor,
      subject: { type: AuditEntity.ORDER, id: change.orderId },
      data: { orderId: change.orderId, operationId: change.operation.id },
      audit: {
        entityType: AuditEntity.ORDER,
        entityId: change.orderId,
        eventType: AUDIT_EVENT_BY_CHANGE[change.kind],
        actionType: AuditActionType.ACTION,
        payload: paymentAuditPayload(change, bookingId),
      },
    });
  }
}

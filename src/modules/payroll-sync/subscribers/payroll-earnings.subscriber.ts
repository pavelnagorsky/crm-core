import { Injectable } from '@nestjs/common';
import { BOOKING_STATE_EVENTS } from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { AbonementRefunded } from '../../loyalty-abonements/events/abonement.events.js';
import { CertificateVoided } from '../../loyalty/events/loyalty.events.js';
import {
  OrderItemsConfirmed,
  OrderItemsReturned,
  OrderVoided,
} from '../../orders/events/order.events.js';
import {
  PaymentRecorded,
  PaymentRefunded,
  PaymentReplaced,
  PaymentVoided,
} from '../../payments/events/payment.events.js';
import { PAYROLL_EARNINGS_QUEUE } from '../../payroll/constants/payroll-sync.constants.js';
import type { PayrollNoteData } from '../interfaces/payroll-note-data.interface.js';
import { PayrollSourceSyncService } from '../services/payroll-source-sync.service.js';

/**
 * Staff commissions follow what happened to visits and sales (docs/refactoring-plan.md, D1): every
 * event that changes a visit, a sold line, a payment (the bonus part of the lines) or a sold
 * certificate or abonement syncs the commission rows of its source to the state it is in now.
 */
@Injectable()
@DomainEventSubscriber(PAYROLL_EARNINGS_QUEUE)
export class PayrollEarningsSubscriber {
  constructor(private readonly sync: PayrollSourceSyncService) {}

  @OnDomainEvent(...BOOKING_STATE_EVENTS)
  onBooking(
    event: DomainEventMessage<PayrollNoteData & { bookingId: string }>,
  ): Promise<void> {
    return this.sync.syncBooking(event.data.bookingId, event);
  }

  @OnDomainEvent(OrderItemsConfirmed, OrderItemsReturned, OrderVoided)
  onOrder(
    event: DomainEventMessage<PayrollNoteData & { orderId: string }>,
  ): Promise<void> {
    return this.sync.syncOrder(event.data.orderId, event);
  }

  /** Bonus parts of the lines follow the payments of the order (docs/loyalty-stage2-api.md, section 13). */
  @OnDomainEvent(PaymentRecorded, PaymentReplaced, PaymentVoided, PaymentRefunded)
  onPayment(
    event: DomainEventMessage<PayrollNoteData & { orderId: string; operationId: string }>,
  ): Promise<void> {
    return this.sync.syncPayment(event.data.orderId, event);
  }

  @OnDomainEvent(CertificateVoided, AbonementRefunded)
  onLoyaltyAccount(
    event: DomainEventMessage<PayrollNoteData & { accountId: string }>,
  ): Promise<void> {
    return this.sync.syncLoyaltyAccount(event.data.accountId, event);
  }
}

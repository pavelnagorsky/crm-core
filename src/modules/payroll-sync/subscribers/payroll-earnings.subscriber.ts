import { Injectable } from '@nestjs/common';
import { BOOKING_STATE_EVENTS } from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import {
  GroupSessionCancelled,
  GroupSessionChanged,
} from '../../group-sessions/events/group-session.events.js';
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
import type { PayrollVisitData } from '../interfaces/payroll-visit-data.interface.js';
import { PayrollSourceSyncService } from '../services/payroll-source-sync.service.js';

/**
 * Staff commissions follow what happened to visits and sales (docs/refactoring-plan.md, D1): every
 * event that changes a visit, a sold line, a payment (the bonus part of the lines) or a sold
 * certificate or abonement, or a group session syncs the commission rows of its source to the state it is in now.
 */
@Injectable()
@DomainEventSubscriber(PAYROLL_EARNINGS_QUEUE)
export class PayrollEarningsSubscriber {
  constructor(private readonly sync: PayrollSourceSyncService) {}

  /** A participant also moves the pay of its group session; a move to another one, of both. */
  @OnDomainEvent(...BOOKING_STATE_EVENTS)
  async onBooking(
    event: DomainEventMessage<PayrollNoteData & PayrollVisitData>,
  ): Promise<void> {
    const { bookingId, before, after } = event.data;
    await this.sync.syncBooking(bookingId, event);
    const sessionIds = new Set(
      [before?.groupSessionId, after?.groupSessionId].filter((id) => !!id),
    );
    for (const sessionId of sessionIds)
      await this.sync.syncGroupSession(sessionId!, event);
  }

  /** The trainer, the day or the life of a session changed (docs/companies-groups-tech.md, 7.3). */
  @OnDomainEvent(GroupSessionChanged, GroupSessionCancelled)
  onGroupSession(
    event: DomainEventMessage<PayrollNoteData & { sessionId: string }>,
  ): Promise<void> {
    return this.sync.syncGroupSession(event.data.sessionId, event);
  }

  @OnDomainEvent(OrderItemsConfirmed, OrderItemsReturned, OrderVoided)
  onOrder(
    event: DomainEventMessage<PayrollNoteData & { orderId: string }>,
  ): Promise<void> {
    return this.sync.syncOrder(event.data.orderId, event);
  }

  /** Bonus parts of the lines follow the payments of the order (docs/loyalty-stage2-api.md, section 13). */
  @OnDomainEvent(
    PaymentRecorded,
    PaymentReplaced,
    PaymentVoided,
    PaymentRefunded,
  )
  onPayment(
    event: DomainEventMessage<
      PayrollNoteData & { orderId: string; operationId: string }
    >,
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

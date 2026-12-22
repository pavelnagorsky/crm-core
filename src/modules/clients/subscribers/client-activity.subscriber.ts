import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { ClientAcquisitionReadService } from '../../bookings/aggregates/services/client-acquisition-read.service.js';
import { BOOKING_STATE_EVENTS } from '../../bookings/events/booking.events.js';
import { BookingBefore } from '../../bookings/interfaces/booking-before.interface.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { OrderEventData } from '../../orders/interfaces/order-event-data.interface.js';
import { ClientOrderStatsService } from '../../orders/aggregates/services/client-order-stats.service.js';
import {
  CLIENT_ACTIVITY_EVENTS_QUEUE,
  CLIENT_ACTIVITY_ORDER_EVENTS,
} from '../constants/client-activity.constants.js';
import { ClientActivityService } from '../services/client-activity.service.js';

/**
 * Keeps the client activity read model (docs/ux-redesign-plan.md, R2/K1) in step with visits
 * and sales. Every event syncs the client the visit or sale belonged to before the change
 * (`clientId` in the event data) and the client it belongs to now, so moving a visit to another
 * client recounts both. Payment events are not needed: a payment mark never changes the money.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_ACTIVITY_EVENTS_QUEUE)
export class ClientActivitySubscriber {
  private readonly logger = new Logger(ClientActivitySubscriber.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: ClientAcquisitionReadService,
    private readonly orders: ClientOrderStatsService,
    private readonly activity: ClientActivityService,
  ) {}

  @OnDomainEvent(...BOOKING_STATE_EVENTS)
  async onBooking(
    event: DomainEventMessage<{ bookingId: string; before?: BookingBefore }>,
  ): Promise<void> {
    const { bookingId, before } = event.data;
    await this.syncSubject({ type: AuditEntity.BOOKING, id: bookingId }, async (tx) => [
      before?.clientId,
      await this.bookings.clientOf(bookingId, tx),
    ]);
  }

  @OnDomainEvent(...CLIENT_ACTIVITY_ORDER_EVENTS)
  async onOrder(event: DomainEventMessage<OrderEventData>): Promise<void> {
    const { orderId, clientId } = event.data;
    await this.syncSubject({ type: AuditEntity.ORDER, id: orderId }, async (tx) => [
      clientId,
      await this.orders.clientOf(orderId, tx),
    ]);
  }

  /** Events of one visit or sale run one at a time, then each client is locked in id order. */
  private async syncSubject(
    subject: { type: AuditEntity; id: string },
    clientsOf: (
      tx: Prisma.TransactionClient,
    ) => Promise<(string | null | undefined)[]>,
  ): Promise<void> {
    const synced = await withTransactionRetry('client-activity', () =>
      this.db.$transaction(async (tx) => {
        await withSubjectLock(tx, subject);
        return this.activity.sync(tx, await clientsOf(tx));
      }),
    );
    this.logger.log(
      `client activity synced: ${subject.type}=${subject.id} clients=${synced.join(',') || '-'}`,
    );
  }
}

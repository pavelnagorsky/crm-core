import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import {
  BookingCancelled,
  BookingCompleted,
  BookingConfirmed,
  BookingDeleted,
  BookingRescheduled,
  BookingRestored,
  BookingStatusChanged,
} from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { CLIENT_PENDING_EMAILS_QUEUE } from '../constants/client-notification-events.constants.js';

/**
 * A booking moved, changed its status or was deleted: its client emails queued before that and
 * not sent yet would mislead, so they are cancelled (docs/refactoring-plan.md, D11). Emails queued
 * after the change describe the booking as it is and stay. A repeat cancels nothing more.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_PENDING_EMAILS_QUEUE, { skipsHistory: true })
export class BookingPendingEmailsSubscriber {
  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
  ) {}

  @OnDomainEvent(
    BookingConfirmed,
    BookingCompleted,
    BookingRestored,
    BookingStatusChanged,
    BookingCancelled,
    BookingDeleted,
    BookingRescheduled,
  )
  async onBookingChanged(
    event: DomainEventMessage<{ bookingId: string }>,
  ): Promise<void> {
    const changedAt = new Date(event.occurredAt);
    await this.db.$transaction((tx) =>
      this.notifications.cancelPendingForBooking(
        event.data.bookingId,
        changedAt,
        tx,
      ),
    );
  }
}

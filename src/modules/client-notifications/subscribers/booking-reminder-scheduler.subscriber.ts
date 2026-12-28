import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import {
  BookingCancelled,
  BookingCompleted,
  BookingConfirmed,
  BookingCreated,
  BookingDeleted,
  BookingRescheduled,
  BookingRestored,
  BookingStatusChanged,
  BookingUpdated,
} from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { CLIENT_BOOKING_REMINDER_QUEUE } from '../constants/client-notification-events.constants.js';
import { BookingReminderService } from '../services/booking-reminder.service.js';

/**
 * Keeps the SMS reminder row of a booking in step with the booking (docs/refactoring-plan.md, Ф8):
 * whatever the event, the row is worked out again from the booking and the location's reminders as
 * they are now, so a redelivered event changes nothing and needs no inbox. Bookings only publish
 * their events. Handlers of one booking run one by one.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_BOOKING_REMINDER_QUEUE, { skipsHistory: true })
export class BookingReminderScheduler {
  constructor(
    private readonly db: DatabaseService,
    private readonly reminders: BookingReminderService,
  ) {}

  @OnDomainEvent(
    BookingCreated,
    BookingRescheduled,
    BookingUpdated,
    BookingConfirmed,
    BookingCancelled,
    BookingRestored,
    BookingStatusChanged,
    BookingCompleted,
    BookingDeleted,
  )
  async onBookingChanged(
    event: DomainEventMessage<{ bookingId: string }>,
  ): Promise<void> {
    const { bookingId } = event.data;
    await this.db.$transaction(async (tx) => {
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      await this.reminders.sync(tx, bookingId);
    });
  }
}

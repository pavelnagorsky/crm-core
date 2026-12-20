import { Injectable } from '@nestjs/common';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import {
  GroupSessionChanged,
  GroupSessionWaitlistChanged,
} from '../../group-sessions/events/group-session.events.js';
import { BOOKINGS_WAITLIST_ENROLLMENT_QUEUE } from '../constants/waitlist-enrollment-queue.constants.js';
import {
  BookingCancelled,
  BookingDeleted,
  BookingRescheduled,
  BookingUpdated,
} from '../events/booking.events.js';
import { BookingBefore } from '../interfaces/booking-before.interface.js';
import { WaitlistEnrollmentService } from '../services/write/waitlist-enrollment.service.js';

/**
 * Whatever may free seats of a session books its waitlist: a participant cancelled, deleted, moved
 * away or with fewer seats, more seats in the session, a guest who left the head of the line. The
 * enrollment looks at the session as it is, so the events may come in any order and more than once.
 */
@Injectable()
@DomainEventSubscriber(BOOKINGS_WAITLIST_ENROLLMENT_QUEUE)
export class WaitlistEnrollmentSubscriber {
  constructor(private readonly enrollment: WaitlistEnrollmentService) {}

  @OnDomainEvent(
    BookingCancelled,
    BookingDeleted,
    BookingRescheduled,
    BookingUpdated,
  )
  async onBookingChanged(
    event: DomainEventMessage<{ before: BookingBefore }>,
  ): Promise<void> {
    const { groupSessionId } = event.data.before;
    if (groupSessionId) await this.enrollment.enroll(groupSessionId);
  }

  @OnDomainEvent(GroupSessionChanged, GroupSessionWaitlistChanged)
  async onSessionChanged(
    event: DomainEventMessage<{ sessionId: string }>,
  ): Promise<void> {
    await this.enrollment.enroll(event.data.sessionId);
  }
}

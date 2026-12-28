import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import {
  BOOKING_STATE_EVENTS,
  BookingDeleted,
} from '../../bookings/events/booking.events.js';
import { BookingEventOrigin } from '../../bookings/enums/booking-event-origin.enum.js';
import { BookingAfter } from '../../bookings/interfaces/booking-after.interface.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { subjectVersionOf } from '../../domain-events/subject-version.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { CLIENT_BOOKING_NOTICE_QUEUE } from '../constants/client-notification-events.constants.js';
import { noticeCheckAt, noticeSendAt } from '../rules/booking-notice.rules.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { NoticeChats } from '../services/notice-chats.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';

type Message = DomainEventMessage<{
  bookingId: string;
  after: BookingAfter;
  origin?: BookingEventOrigin;
}>;

/** The client hears of the series in one message (`GroupSeriesNoticeSender`), not of every booking. */
const TOLD_BY_SERIES: readonly (BookingEventOrigin | undefined)[] = [
  BookingEventOrigin.SERIES,
  BookingEventOrigin.SERIES_MEMBER,
];

/**
 * Keeps `BookingClientNotice` in step with the booking events (docs/client-notice-state-plan.md,
 * 4.4). It decides nothing about what to say: a change by staff only plans a check after the undo
 * window, and what the client is told is worked out then, from what they know and the booking as it
 * is (`BookingNoticeSender`). A change by the client tells us what they saw, which is what they
 * know now; so does a change that came with a whole series, and a visit of an
 * imported history: the client has lived through it, and a later change is compared with it. All are monotone, so the events may come in any order and more than once.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_BOOKING_NOTICE_QUEUE)
export class BookingNoticeScheduler {
  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly notices: BookingNoticeService,
    private readonly locations: SmsLocationService,
    private readonly bookings: SmsBookingReader,
    private readonly chats: NoticeChats,
  ) {}

  @OnDomainEvent(...BOOKING_STATE_EVENTS)
  async onBookingChanged(event: Message): Promise<void> {
    const { bookingId, after, origin } = event.data;
    // Not read inside the transaction: the zone of a location is stable.
    const timezone = event.locationId
      ? (await this.locations.profile(event.locationId)).timezone
      : null;
    await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, event, CLIENT_BOOKING_NOTICE_QUEUE)))
        return;
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      if (event.type === BookingDeleted.type) {
        await this.notices.remove(tx, bookingId);
        return;
      }
      if (
        event.history ||
        event.actor.role === AuditActorRole.CLIENT ||
        TOLD_BY_SERIES.includes(origin)
      ) {
        await this.notices.advanceKnown(tx, bookingId, {
          status: after.status,
          startAt: new Date(after.startAt),
          total: new Prisma.Decimal(after.servicesTotal),
          staffIds: after.staffIds,
          version: subjectVersionOf(event),
        });
        return;
      }
      if (!event.locationId || !timezone) return;
      const at = new Date(event.occurredAt);
      const subject = { id: bookingId, locationId: event.locationId };
      // Nobody undoes the system's booking from the waitlist, and the session is soon.
      if (origin === BookingEventOrigin.WAITLIST)
        return this.notices.planDue(tx, subject, at);
      const soon = noticeCheckAt(at);
      const morning = noticeSendAt(at, timezone);
      return soon < morning && (await this.readsBot(tx, bookingId))
        ? this.notices.planDue(tx, subject, soon, { insteadOf: morning })
        : this.notices.planDue(tx, subject, morning);
    });
  }

  /** The bot of the salon wakes nobody: with its chat the client hears at night too. */
  private async readsBot(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ): Promise<boolean> {
    const booking = await this.bookings.findForNotice(bookingId, tx);
    return (
      booking !== null && (await this.chats.ofBooking(booking, tx)) !== null
    );
  }
}

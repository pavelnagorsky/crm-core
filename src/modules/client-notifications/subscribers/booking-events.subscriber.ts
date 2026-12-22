import { Injectable, Logger } from '@nestjs/common';
import { BookingStatus, Prisma, SmsMessageKind } from '@prisma/client';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import {
  BookingConfirmed,
  BookingCreated,
  BookingCancelled,
  BookingRescheduled,
  BookingRestored,
  BookingReviewRequestDue,
  BookingStatusChanged,
} from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import {
  CLIENT_NOTIFICATIONS_EVENTS_QUEUE,
  NOTICE_ACTIVE_STATUSES,
} from '../constants/client-notification-events.constants.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { confirmationIsTold } from '../rules/booking-notice.rules.js';
import { knownFrom } from '../rules/known-booking.rules.js';
import { BookingEmailService } from '../services/booking-email.service.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { BookingSmsService } from '../services/booking-sms.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';

type Message<E> = DomainEventMessage<DomainEventData<E>>;

/**
 * Emails and SMS to the client about booking events. The texts follow the booking as it is
 * when the event is handled; a deleted booking or a visit that started gets nothing. Each event
 * queues its messages once: the mark of the event and the messages commit together.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_NOTIFICATIONS_EVENTS_QUEUE)
export class BookingEventsSubscriber {
  private readonly logger = new Logger(BookingEventsSubscriber.name);

  constructor(
    private readonly bookings: SmsBookingReader,
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly emails: BookingEmailService,
    private readonly sms: BookingSmsService,
    private readonly locations: SmsLocationService,
    private readonly reviews: ReviewsFacade,
    private readonly notices: BookingNoticeService,
  ) {}

  /** The client booked online: a request hears it waits, a confirmed booking gets the SMS too. */
  @OnDomainEvent(BookingCreated)
  async onCreated(event: Message<typeof BookingCreated>): Promise<void> {
    if (event.actor.role !== AuditActorRole.CLIENT) return;
    await this.handle(event, event.data.bookingId, async (booking, tx) => {
      // Confirmed or cancelled since: the later event tells the client.
      if (booking.status !== event.data.status || !isAhead(booking)) return;
      await this.emails.queueCreated(tx, booking);
      await this.sms.queueEvent(tx, booking, SmsMessageKind.SELF_BOOKED);
      return true;
    });
  }

  /** The client moved the visit. */
  @OnDomainEvent(BookingRescheduled)
  async onRescheduled(
    event: Message<typeof BookingRescheduled>,
  ): Promise<void> {
    if (event.actor.role !== AuditActorRole.CLIENT) return;
    const previousStartAt = new Date(event.data.before.startAt);
    await this.handle(event, event.data.bookingId, async (booking, tx) => {
      if (
        !NOTICE_ACTIVE_STATUSES.includes(booking.status) ||
        !isAhead(booking) ||
        booking.startAt.getTime() === previousStartAt.getTime()
      )
        return;
      // A location that confirms online bookings by hand takes the new time as a request again.
      const variant =
        booking.status === BookingStatus.PENDING
          ? 'RESCHEDULED_PENDING'
          : 'RESCHEDULED';
      await this.emails.queueStatus(tx, booking, variant, {
        previousStartAt,
        previousServicesTotal: event.data.previousServicesTotal,
      });
      await this.sms.queueEvent(tx, booking, SmsMessageKind.SELF_RESCHEDULED);
      return true;
    });
  }

  /**
   * The client cancelled by the link: the email confirms it. No SMS: the screen has just said
   * it, and SMS cost the salon money.
   */
  @OnDomainEvent(BookingCancelled)
  async onCancelled(event: Message<typeof BookingCancelled>): Promise<void> {
    if (event.actor.role !== AuditActorRole.CLIENT) return;
    await this.handle(event, event.data.bookingId, async (booking, tx) => {
      if (booking.status !== BookingStatus.CANCELLED || !isAhead(booking))
        return;
      await this.emails.queueStatus(tx, booking, 'CANCELLED_BY_CLIENT');
      return true;
    });
  }

  /** Staff confirmed a request: the client is told. */
  @OnDomainEvent(BookingConfirmed)
  async onConfirmed(event: Message<typeof BookingConfirmed>): Promise<void> {
    if (event.data.before.status !== BookingStatus.PENDING) return;
    await this.handle(event, event.data.bookingId, async (booking, tx) => {
      if (!confirmationIsTold(event.data.before.status, booking, new Date()))
        return;
      await this.emails.queueStatus(tx, booking, 'CONFIRMED');
      await this.sms.queueEvent(tx, booking, SmsMessageKind.REQUEST_CONFIRMED);
      return true;
    });
  }

  /** Staff brought a cancelled booking back as confirmed: the email only, as before. */
  @OnDomainEvent(BookingRestored)
  async onRestored(event: Message<typeof BookingRestored>): Promise<void> {
    if (event.actor.role === AuditActorRole.CLIENT) return;
    await this.confirmedAgain(event, event.data.bookingId);
  }

  /**
   * Staff set CONFIRMED from another status (a no-show and the like): the email only, as
   * before. A request confirmed comes as `BookingConfirmed`.
   */
  @OnDomainEvent(BookingStatusChanged)
  async onStatusChanged(
    event: Message<typeof BookingStatusChanged>,
  ): Promise<void> {
    if (
      event.actor.role === AuditActorRole.CLIENT ||
      event.data.to !== BookingStatus.CONFIRMED ||
      event.data.from === BookingStatus.PENDING
    )
      return;
    await this.confirmedAgain(event, event.data.bookingId);
  }

  /** A completed visit, still without a review, while the location collects them. */
  @OnDomainEvent(BookingReviewRequestDue)
  async onReviewRequestDue(
    event: Message<typeof BookingReviewRequestDue>,
  ): Promise<void> {
    const { bookingId } = event.data;
    await this.handle(event, bookingId, async (booking, tx) => {
      if (
        booking.status !== BookingStatus.COMPLETED ||
        !(await this.locations.reviewsEnabled(booking.locationId, tx)) ||
        (await this.reviews.findReviewedBookingIds([bookingId], tx)).has(bookingId)
      )
        return;
      await this.emails.queueReviewRequest(tx, booking);
      await this.sms.queueReviewRequest(tx, booking);
    });
  }

  /** The CONFIRMED email for a booking confirmed now; no SMS, `REQUEST_CONFIRMED` is for requests. */
  private async confirmedAgain(
    event: DomainEventMessage,
    bookingId: string,
  ): Promise<void> {
    await this.handle(event, bookingId, async (booking, tx) => {
      if (booking.status !== BookingStatus.CONFIRMED || !isAhead(booking))
        return;
      await this.emails.queueStatus(tx, booking, 'CONFIRMED');
      return true;
    });
  }

  /**
   * Runs `work` once per event, in one transaction with the mark of the event and under the lock of
   * the booking, on the booking as it is then. `work` returns true when it told the client: they then
   * know the booking as it is now (`BookingClientNotice`), so a later change is told from there.
   */
  private async handle(
    event: DomainEventMessage,
    bookingId: string,
    work: (
      booking: NoticeBooking,
      tx: Prisma.TransactionClient,
    ) => Promise<boolean | void>,
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      if (
        !(await this.inbox.claim(tx, event, CLIENT_NOTIFICATIONS_EVENTS_QUEUE))
      ) {
        this.logger.log(
          `event already handled: eventId=${event.id} type=${event.type}`,
        );
        return;
      }
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      const booking = await this.bookings.findForNotice(bookingId, tx);
      if (!booking) return;
      if ((await work(booking, tx)) === true)
        await this.notices.advanceKnown(tx, bookingId, knownFrom(booking));
    });
  }
}

/** The visit has not started: a notice about it still makes sense. */
function isAhead(booking: NoticeBooking): boolean {
  return booking.startAt.getTime() > Date.now();
}

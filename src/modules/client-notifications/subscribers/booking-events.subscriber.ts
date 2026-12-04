import { Injectable, Logger } from '@nestjs/common';
import {
  BookingStatus,
  ClientNoticeType,
  Prisma,
  SmsMessageKind,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import {
  BookingClientNoticeDue,
  BookingConfirmed,
  BookingCreated,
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
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import {
  CLIENT_NOTIFICATIONS_EVENTS_QUEUE,
  NOTICE_ACTIVE_STATUSES,
} from '../constants/client-notification-events.constants.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { BookingEmailService } from '../services/booking-email.service.js';
import { BookingSmsService } from '../services/booking-sms.service.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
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
    private readonly settings: ClientNotificationSettingsService,
    private readonly locations: SmsLocationService,
    private readonly reviews: ReviewsFacade,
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
      await this.emails.queueStatus(tx, booking, 'RESCHEDULED', {
        previousStartAt,
        previousServicesTotal: event.data.previousServicesTotal,
      });
      await this.sms.queueEvent(tx, booking, SmsMessageKind.SELF_RESCHEDULED);
    });
  }

  /** Staff confirmed a request. The client who confirmed by the link is not told. */
  @OnDomainEvent(BookingConfirmed)
  async onConfirmed(event: Message<typeof BookingConfirmed>): Promise<void> {
    if (
      event.actor.role === AuditActorRole.CLIENT ||
      event.data.before.status !== BookingStatus.PENDING
    )
      return;
    await this.handle(event, event.data.bookingId, async (booking, tx) => {
      if (booking.status !== BookingStatus.CONFIRMED || !isAhead(booking))
        return;
      await this.emails.queueStatus(tx, booking, 'CONFIRMED');
      await this.sms.queueEvent(tx, booking, SmsMessageKind.REQUEST_CONFIRMED);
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

  /**
   * A staff change after its undo window: each channel by the location's settings. The notice
   * is checked again against the booking now.
   */
  @OnDomainEvent(BookingClientNoticeDue)
  async onClientNoticeDue(
    event: Message<typeof BookingClientNoticeDue>,
  ): Promise<void> {
    const { data } = event;
    await this.handle(event, data.bookingId, async (booking, tx) => {
      if (!isAhead(booking)) return;
      const settings = await this.settings.get(booking.locationId);
      switch (data.notice) {
        case ClientNoticeType.CREATED:
          if (!isNoticeActive(booking)) return;
          if (settings.emailStaffCreated)
            await this.emails.queueCreated(tx, booking);
          await this.sms.queueEvent(tx, booking, SmsMessageKind.STAFF_CREATED);
          return;
        case ClientNoticeType.RESCHEDULED: {
          const previousStartAt = data.previousStartAt
            ? new Date(data.previousStartAt)
            : null;
          if (
            !isNoticeActive(booking) ||
            !previousStartAt ||
            previousStartAt.getTime() === booking.startAt.getTime()
          )
            return;
          if (settings.emailStaffRescheduled)
            await this.emails.queueStatus(tx, booking, 'RESCHEDULED', {
              previousStartAt,
              previousServicesTotal: data.previousServicesTotal,
            });
          await this.sms.queueEvent(
            tx,
            booking,
            SmsMessageKind.STAFF_RESCHEDULED,
          );
          return;
        }
        case ClientNoticeType.CANCELLED:
          if (booking.status !== BookingStatus.CANCELLED) return;
          if (settings.emailStaffCancelled)
            await this.emails.queueStatus(tx, booking, 'CANCELLED', {
              cancellationReason: data.cancellationReason,
            });
          await this.sms.queueEvent(
            tx,
            booking,
            SmsMessageKind.STAFF_CANCELLED,
          );
          return;
      }
    });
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
        !(await this.locations.reviewsEnabled(booking.locationId)) ||
        (await this.reviews.findReviewedBookingIds([bookingId])).has(bookingId)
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
    });
  }

  /** Reads the booking and runs `work` once per event, in one transaction with the mark. */
  private async handle(
    event: DomainEventMessage,
    bookingId: string,
    work: (
      booking: NoticeBooking,
      tx: Prisma.TransactionClient,
    ) => Promise<void>,
  ): Promise<void> {
    const booking = await this.bookings.findForNotice(bookingId);
    if (!booking) return;
    await this.db.$transaction(async (tx) => {
      if (
        !(await this.inbox.claim(tx, event, CLIENT_NOTIFICATIONS_EVENTS_QUEUE))
      ) {
        this.logger.log(
          `event already handled: eventId=${event.id} type=${event.type}`,
        );
        return;
      }
      await work(booking, tx);
    });
  }
}

/** The visit has not started: a notice about it still makes sense. */
function isAhead(booking: NoticeBooking): boolean {
  return booking.startAt.getTime() > Date.now();
}

/** A new or moved visit the client wants to hear about. */
function isNoticeActive(booking: NoticeBooking): boolean {
  return (
    booking.notifyClient && NOTICE_ACTIVE_STATUSES.includes(booking.status)
  );
}

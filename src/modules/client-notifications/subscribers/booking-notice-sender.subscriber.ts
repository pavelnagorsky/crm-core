import { Injectable } from '@nestjs/common';
import { BookingClientNoticeType, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { CLIENT_BOOKING_NOTICE_DUE_QUEUE } from '../constants/client-notification-events.constants.js';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';
import { BookingNoticeDue } from '../events/client-notifications.events.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { NoticeCause } from '../interfaces/notice-cause.interface.js';
import { ToldNotice } from '../interfaces/told-notice.interface.js';
import { noticeFor } from '../rules/booking-notice.rules.js';
import {
  awaitsClientCreation,
  knownFrom,
  knownOf,
} from '../rules/known-booking.rules.js';
import { noticeEmailIsOn } from '../rules/notice-email.rules.js';
import { noticeSmsKind } from '../rules/notice-sms-kind.rules.js';
import { eventSendAt, isNight } from '../rules/sms-night.rules.js';
import { BookingEmailService } from '../services/booking-email.service.js';
import { BookingMessengerService } from '../services/booking-messenger.service.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';

/**
 * Tells the client what changed once the undo window of a staff change passed (docs/
 * client-notice-state-plan.md, 4.5). What to say is the difference between what the client knows
 * and the booking as it is now (`noticeFor`); each channel goes by the settings of the location.
 * Afterwards the client knows the booking as it is, even when nothing was sent: staff said that
 * the client is told another way. The event of an older due time finds another time on the row and
 * does nothing.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_BOOKING_NOTICE_DUE_QUEUE, { skipsHistory: true })
export class BookingNoticeSender {
  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly bookings: SmsBookingReader,
    private readonly notices: BookingNoticeService,
    private readonly emails: BookingEmailService,
    private readonly messenger: BookingMessengerService,
    private readonly settings: ClientNotificationSettingsService,
    private readonly locations: SmsLocationService,
    private readonly bot: ClientBotMessages,
  ) {}

  @OnDomainEvent(BookingNoticeDue)
  async onDue(
    event: DomainEventMessage<DomainEventData<typeof BookingNoticeDue>>,
    now = new Date(),
  ): Promise<void> {
    const { bookingId, sendAt } = event.data;
    const messageId = await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, event, CLIENT_BOOKING_NOTICE_DUE_QUEUE)))
        return null;
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      const row = await this.notices.find(bookingId, tx);
      if (!row?.dueAt || row.dueAt.toISOString() !== sendAt) return null;
      // The event may come a moment before the clock of this host reaches the time.
      const at = now < row.dueAt ? row.dueAt : now;
      const booking = await this.bookings.findForNotice(bookingId, tx);
      if (!booking) {
        await this.notices.remove(tx, bookingId);
        return null;
      }
      // The creation event of an online booking says what the client saw; it is not handled yet.
      // The queue tries again.
      if (awaitsClientCreation(booking, row))
        throw new Error(
          `The client's view of booking ${bookingId} is not recorded yet`,
        );
      const known = knownOf(row);
      const type = noticeFor(known, booking, at);
      const morning =
        type && (await this.postponedTo(tx, booking, type, known, at));
      if (morning) {
        await this.notices.planDue(tx, booking, morning);
        return null;
      }
      const told =
        type &&
        (await this.send(tx, booking, type, { eventId: event.id, known }, at));
      await this.notices.advanceKnown(tx, bookingId, knownFrom(booking));
      await this.notices.clearDue(tx, bookingId);
      return told?.messageId ?? null;
    });
    if (messageId) await this.bot.deliver(messageId);
  }

  /** The message and the email: which of them are on is decided by the settings of the location. */
  private async send(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
    type: BookingClientNoticeType,
    cause: NoticeCause,
    at: Date,
  ): Promise<ToldNotice> {
    const told = await this.messenger.queueEvent(
      tx,
      booking,
      noticeSmsKind(type, booking.sessionCancelled),
      cause,
      at,
    );
    const settings = await this.settings.get(booking.locationId, tx);
    if (noticeEmailIsOn(type, settings, told.channel))
      await this.queueEmail(tx, booking, type, cause.known ?? null);
    return told;
  }

  private async queueEmail(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
    type: BookingClientNoticeType,
    known: KnownBooking | null,
  ): Promise<void> {
    switch (type) {
      case BookingClientNoticeType.CREATED:
        return this.emails.queueCreated(tx, booking);
      case BookingClientNoticeType.RESCHEDULED:
        return this.emails.queueStatus(tx, booking, 'RESCHEDULED', {
          previousStartAt: known?.startAt ?? null,
          previousServicesTotal: known?.total.toFixed(2) ?? null,
        });
      case BookingClientNoticeType.CANCELLED:
        return this.emails.queueStatus(
          tx,
          booking,
          booking.sessionCancelled ? 'SESSION_CANCELLED' : 'CANCELLED',
          { cancellationReason: booking.cancellationReason },
        );
      case BookingClientNoticeType.STAFF_CHANGED:
        return this.emails.queueStatus(tx, booking, 'STAFF_CHANGED');
      case BookingClientNoticeType.WAITLIST_ENROLLED:
        return this.emails.queueStatus(tx, booking, 'WAITLIST_ENROLLED');
    }
  }

  /**
   * At night only the bot tells a change, without a sound. The chat was there when the check was planned; without it now
   * the client hears in the morning. A seat from the waitlist does not wait: the session is soon.
   */
  private async postponedTo(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
    type: BookingClientNoticeType,
    known: KnownBooking | null,
    at: Date,
  ): Promise<Date | null> {
    if (type === BookingClientNoticeType.WAITLIST_ENROLLED) return null;
    const { timezone } = await this.locations.profile(booking.locationId, tx);
    if (!isNight(at, timezone)) return null;
    const channel = await this.messenger.channel(
      booking,
      noticeSmsKind(type, booking.sessionCancelled),
      known,
      at,
      tx,
    );
    return channel === ClientNoticeChannel.TELEGRAM
      ? null
      : eventSendAt(at, timezone);
  }
}

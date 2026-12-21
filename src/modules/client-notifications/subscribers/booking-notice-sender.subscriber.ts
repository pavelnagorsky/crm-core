import { Injectable } from '@nestjs/common';
import {
  BookingClientNotice,
  BookingClientNoticeType,
  Prisma,
  SmsMessageKind,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { CLIENT_BOOKING_NOTICE_DUE_QUEUE } from '../constants/client-notification-events.constants.js';
import { BookingNoticeDue } from '../events/client-notifications.events.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { noticeFor } from '../rules/booking-notice.rules.js';
import {
  awaitsClientCreation,
  knownFrom,
  knownOf,
} from '../rules/known-booking.rules.js';
import { BookingEmailService } from '../services/booking-email.service.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { BookingSmsService } from '../services/booking-sms.service.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';

/**
 * Tells the client what changed once the undo window of a staff change passed (docs/
 * client-notice-state-plan.md, 4.5). What to say is the difference between what the client knows
 * and the booking as it is now (`noticeFor`); each channel goes by the settings of the location.
 * Afterwards the client knows the booking as it is, even when nothing was sent: staff said that
 * the client is told another way. The event of an older due time finds another time on the row and
 * does nothing.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_BOOKING_NOTICE_DUE_QUEUE)
export class BookingNoticeSender {
  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly bookings: SmsBookingReader,
    private readonly notices: BookingNoticeService,
    private readonly emails: BookingEmailService,
    private readonly sms: BookingSmsService,
    private readonly settings: ClientNotificationSettingsService,
  ) {}

  @OnDomainEvent(BookingNoticeDue)
  async onDue(
    event: DomainEventMessage<DomainEventData<typeof BookingNoticeDue>>,
    now = new Date(),
  ): Promise<void> {
    const { bookingId, sendAt } = event.data;
    await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, event, CLIENT_BOOKING_NOTICE_DUE_QUEUE)))
        return;
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      const row = await this.notices.find(bookingId, tx);
      if (!row?.dueAt || row.dueAt.toISOString() !== sendAt) return;
      const booking = await this.bookings.findForNotice(bookingId, tx);
      if (!booking) {
        await this.notices.remove(tx, bookingId);
        return;
      }
      // The creation event of an online booking says what the client saw; it is not handled yet.
      // The queue tries again.
      if (awaitsClientCreation(booking, row))
        throw new Error(
          `The client's view of booking ${bookingId} is not recorded yet`,
        );
      const known = knownOf(row);
      const type = noticeFor(known, booking, now);
      if (type) await this.send(tx, booking, row, known, type);
      await this.notices.advanceKnown(tx, bookingId, knownFrom(booking));
      await this.notices.clearDue(tx, bookingId);
    });
  }

  private async send(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
    row: BookingClientNotice,
    known: KnownBooking | null,
    type: BookingClientNoticeType,
  ): Promise<void> {
    const settings = await this.settings.get(booking.locationId, tx);
    switch (type) {
      case BookingClientNoticeType.CREATED:
        if (settings.emailStaffCreated)
          await this.emails.queueCreated(tx, booking);
        await this.sms.queueEvent(tx, booking, SmsMessageKind.STAFF_CREATED);
        return;
      case BookingClientNoticeType.RESCHEDULED:
        if (settings.emailStaffRescheduled)
          await this.emails.queueStatus(tx, booking, 'RESCHEDULED', {
            previousStartAt: known?.startAt ?? null,
            previousServicesTotal: known?.total.toFixed(2) ?? null,
          });
        await this.sms.queueEvent(
          tx,
          booking,
          SmsMessageKind.STAFF_RESCHEDULED,
        );
        return;
      case BookingClientNoticeType.CANCELLED:
        if (settings.emailStaffCancelled)
          await this.emails.queueStatus(
            tx,
            booking,
            booking.sessionCancelled ? 'SESSION_CANCELLED' : 'CANCELLED',
            { cancellationReason: booking.cancellationReason },
          );
        await this.sms.queueEvent(
          tx,
          booking,
          booking.sessionCancelled
            ? SmsMessageKind.SESSION_CANCELLED
            : SmsMessageKind.STAFF_CANCELLED,
        );
        return;
      case BookingClientNoticeType.STAFF_CHANGED:
        if (settings.emailStaffRescheduled)
          await this.emails.queueStatus(tx, booking, 'STAFF_CHANGED');
        await this.sms.queueEvent(
          tx,
          booking,
          SmsMessageKind.SESSION_STAFF_CHANGED,
        );
        return;
      case BookingClientNoticeType.WAITLIST_ENROLLED:
        // SMS first: it is read sooner. Without it the email, without both the status by the link.
        if (
          !(await this.sms.queueEvent(
            tx,
            booking,
            SmsMessageKind.WAITLIST_ENROLLED,
          ))
        )
          await this.emails.queueStatus(tx, booking, 'WAITLIST_ENROLLED');
        return;
    }
  }
}

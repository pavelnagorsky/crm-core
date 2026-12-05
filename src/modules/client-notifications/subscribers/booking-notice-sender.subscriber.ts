import { Injectable } from '@nestjs/common';
import {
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
import { BookingNoticeState } from '../interfaces/booking-notice-state.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { noticeToSend } from '../rules/booking-notice.rules.js';
import { BookingEmailService } from '../services/booking-email.service.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { BookingSmsService } from '../services/booking-sms.service.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';

/**
 * Sends the pending notice of a staff change once its undo window passed: each channel by the
 * location's settings. What to say follows the booking now; a notice that no longer applies is
 * only removed. The event of an older send time finds another time on the notice and does nothing.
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
      const notice = await this.notices.find(bookingId, tx);
      if (!notice || notice.sendAt.toISOString() !== sendAt) return;
      await this.notices.remove(tx, bookingId);
      const booking = await this.bookings.findForNotice(bookingId);
      if (!booking) return;
      const type = noticeToSend(notice, booking, now);
      if (type) await this.send(tx, booking, notice, type);
    });
  }

  private async send(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
    notice: BookingNoticeState,
    type: BookingClientNoticeType,
  ): Promise<void> {
    const settings = await this.settings.get(booking.locationId);
    switch (type) {
      case BookingClientNoticeType.CREATED:
        if (settings.emailStaffCreated)
          await this.emails.queueCreated(tx, booking);
        await this.sms.queueEvent(tx, booking, SmsMessageKind.STAFF_CREATED);
        return;
      case BookingClientNoticeType.RESCHEDULED:
        if (settings.emailStaffRescheduled)
          await this.emails.queueStatus(tx, booking, 'RESCHEDULED', {
            previousStartAt: notice.fromStartAt,
            previousServicesTotal: notice.fromTotal?.toFixed(2) ?? null,
          });
        await this.sms.queueEvent(
          tx,
          booking,
          SmsMessageKind.STAFF_RESCHEDULED,
        );
        return;
      case BookingClientNoticeType.CANCELLED:
        if (settings.emailStaffCancelled)
          await this.emails.queueStatus(tx, booking, 'CANCELLED', {
            cancellationReason: booking.cancellationReason,
          });
        await this.sms.queueEvent(tx, booking, SmsMessageKind.STAFF_CANCELLED);
        return;
    }
  }
}

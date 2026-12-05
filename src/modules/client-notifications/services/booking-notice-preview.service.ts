import { Injectable } from '@nestjs/common';
import { NOTICE_ACTIVE_STATUSES } from '../constants/client-notification-events.constants.js';
import { BookingNoticeBefore } from '../interfaces/booking-notice-before.interface.js';
import { BookingNoticeBooking } from '../interfaces/booking-notice-booking.interface.js';
import { BookingNoticeState } from '../interfaces/booking-notice-state.interface.js';
import {
  createdNotice,
  noticeSendAt,
  staffMovedNotice,
} from '../rules/booking-notice.rules.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsLocationService } from './sms-location.service.js';

/**
 * The notice a staff write leaves pending, for its API answer: `BookingNoticeScheduler` writes
 * the notice only when it handles the event, after the answer. Same rules, nothing is written.
 */
@Injectable()
export class BookingNoticePreviewService {
  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly locations: SmsLocationService,
  ) {}

  async created(
    booking: BookingNoticeBooking,
  ): Promise<BookingNoticeState | null> {
    const settings = await this.settings.get(booking.locationId);
    return createdNotice(
      booking,
      settings.emailStaffCreated,
      booking.updatedAt,
      await this.sendAt(booking),
    );
  }

  /** `pending` is the notice read before the edit. */
  async edited(
    pending: BookingNoticeState | null,
    before: BookingNoticeBefore,
    after: BookingNoticeBooking,
  ): Promise<BookingNoticeState | null> {
    // Completed by a payment in the same edit.
    if (
      after.status !== before.status &&
      !NOTICE_ACTIVE_STATUSES.includes(after.status)
    )
      return null;
    if (after.startAt.getTime() === before.startAt.getTime()) return pending;
    const settings = await this.settings.get(after.locationId);
    return staffMovedNotice(
      pending,
      before,
      after,
      settings.emailStaffRescheduled,
      after.updatedAt,
      await this.sendAt(after),
    );
  }

  private async sendAt(booking: BookingNoticeBooking): Promise<Date> {
    const { timezone } = await this.locations.profile(booking.locationId);
    return noticeSendAt(booking.updatedAt, timezone);
  }
}

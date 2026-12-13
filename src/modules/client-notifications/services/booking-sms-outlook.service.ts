import { Injectable } from '@nestjs/common';
import { BookingStatus, SmsMessageKind } from '@prisma/client';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { smsEventSetting } from '../constants/sms-event-settings.constants.js';
import { BookingSmsOutlook } from '../interfaces/booking-sms-outlook.interface.js';
import { usesLink } from '../rules/sms-link.rules.js';
import { eventSendAt } from '../rules/sms-night.rules.js';
import { BookingReminderService } from './booking-reminder.service.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsBookingReader } from './sms-booking-reader.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsReadyConnectionService } from './sms-ready-connection.service.js';

const NONE: BookingSmsOutlook = {
  nextReminderAt: null,
  confirmationSms: false,
  bookedSmsWithLink: false,
};

/**
 * The SMS a guest screen may promise: the same checks the senders make (a ready connection, a
 * phone, the event switched on, the night rule), so the screen never promises an SMS that the
 * location cannot send. It speaks of sending, not of delivery.
 */
@Injectable()
export class BookingSmsOutlookService {
  constructor(
    private readonly bookings: SmsBookingReader,
    private readonly connections: SmsReadyConnectionService,
    private readonly settings: ClientNotificationSettingsService,
    private readonly locations: SmsLocationService,
    private readonly reminders: BookingReminderService,
  ) {}

  async outlook(bookingId: string, now = new Date()): Promise<BookingSmsOutlook> {
    const booking = await this.bookings.findForReminder(bookingId);
    if (!booking?.clientPhone?.trim() || booking.startAt <= now) return NONE;
    if (!(await this.connections.find(booking.locationId))) return NONE;
    const [row, profile, reminder] = await Promise.all([
      this.settings.get(booking.locationId),
      this.locations.profile(booking.locationId),
      this.reminders.upcoming(booking, now),
    ]);
    const booked = smsEventSetting(SmsMessageKind.SELF_BOOKED);
    const confirmed = smsEventSetting(SmsMessageKind.REQUEST_CONFIRMED);
    return {
      nextReminderAt: reminder?.sendAt ?? null,
      confirmationSms:
        booking.status === BookingStatus.PENDING && row[confirmed.toggle],
      bookedSmsWithLink:
        booking.status === BookingStatus.CONFIRMED &&
        row[booked.toggle] &&
        usesLink(row[booked.text] ?? SMS_DEFAULT_TEXTS[booked.kind]) &&
        eventSendAt(now, profile.timezone) < booking.startAt,
    };
  }
}

import { Injectable } from '@nestjs/common';
import { BookingStatus, SmsMessageKind } from '@prisma/client';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { smsEventSetting } from '../constants/sms-event-settings.constants.js';
import { BookingSmsOutlook } from '../interfaces/booking-sms-outlook.interface.js';
import { usesLink } from '../rules/sms-link.rules.js';
import { eventSendAt } from '../rules/sms-night.rules.js';
import { BookingReminderService } from './booking-reminder.service.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { NoticeChats } from './notice-chats.service.js';
import { SmsBookingReader } from './sms-booking-reader.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsReadyConnectionService } from './sms-ready-connection.service.js';

const NONE: BookingSmsOutlook = {
  nextReminderAt: null,
  nextTelegramReminderAt: null,
  confirmationSms: false,
  confirmationTelegram: false,
  bookedSmsWithLink: false,
};

/**
 * The messages a guest screen may promise: the same checks the senders make (the chat in the bot of the salon, else a
 * ready connection and a phone, the event switched on, the night rule), so the screen never promises what the location
 * cannot send. It speaks of sending, not of delivery.
 */
@Injectable()
export class BookingSmsOutlookService {
  constructor(
    private readonly bookings: SmsBookingReader,
    private readonly connections: SmsReadyConnectionService,
    private readonly settings: ClientNotificationSettingsService,
    private readonly locations: SmsLocationService,
    private readonly reminders: BookingReminderService,
    private readonly chats: NoticeChats,
  ) {}

  async outlook(
    bookingId: string,
    now = new Date(),
  ): Promise<BookingSmsOutlook> {
    const booking = await this.bookings.findForReminder(bookingId);
    if (!booking || booking.startAt <= now) return NONE;
    const [chat, connection] = await Promise.all([
      this.chats.ofBooking(booking),
      booking.clientPhone?.trim()
        ? this.connections.find(booking.locationId)
        : null,
    ]);
    const hasBot = chat !== null;
    const hasSms = connection !== null;
    if (!hasBot && !hasSms) return NONE;
    const [row, profile, reminder] = await Promise.all([
      this.settings.get(booking.locationId),
      this.locations.profile(booking.locationId),
      this.reminders.upcoming(booking, now, { telegram: hasBot, sms: hasSms }),
    ]);
    const booked = smsEventSetting(SmsMessageKind.SELF_BOOKED);
    const confirmed = smsEventSetting(SmsMessageKind.REQUEST_CONFIRMED);
    const isRequest = booking.status === BookingStatus.PENDING;
    const remindsInBot = hasBot && reminder?.telegram === true;
    return {
      nextReminderAt: remindsInBot ? null : (reminder?.sendAt ?? null),
      nextTelegramReminderAt: remindsInBot ? reminder.sendAt : null,
      confirmationSms: isRequest && !hasBot && row[confirmed.toggle],
      confirmationTelegram: isRequest && hasBot,
      bookedSmsWithLink:
        booking.status === BookingStatus.CONFIRMED &&
        hasSms &&
        !(hasBot && row.telegramSelfBooked) &&
        row[booked.toggle] &&
        usesLink(row[booked.text] ?? SMS_DEFAULT_TEXTS[booked.kind]) &&
        eventSendAt(now, profile.timezone) < booking.startAt,
    };
  }
}

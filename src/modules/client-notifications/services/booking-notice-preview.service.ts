import { Injectable } from '@nestjs/common';
import { BookingClientNotice, BookingClientNoticeType } from '@prisma/client';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';
import { BookingNoticeBooking } from '../interfaces/booking-notice-booking.interface.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import { PendingNotice } from '../interfaces/pending-notice.interface.js';
import { PendingNoticeBooking } from '../interfaces/pending-notice-booking.type.js';
import {
  noticeCheckAt,
  noticeFor,
  noticeSendAt,
} from '../rules/booking-notice.rules.js';
import { knownOf } from '../rules/known-booking.rules.js';
import { noticeEmailIsOn } from '../rules/notice-email.rules.js';
import { noticeSmsKind } from '../rules/notice-sms-kind.rules.js';
import { BookingMessengerService } from './booking-messenger.service.js';
import { BookingNoticeService } from './booking-notice.service.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsLocationService } from './sms-location.service.js';

/**
 * The notice for the API answers, worked out by the same rule the sender uses (`noticeFor`): what the
 * client knows against the booking. Nothing is written; `BookingNoticeScheduler` and
 * `BookingNoticeSender` do that when they handle the events, after the answer. The channel is the one they would choose
 * now.
 */
@Injectable()
export class BookingNoticePreviewService {
  constructor(
    private readonly notices: BookingNoticeService,
    private readonly locations: SmsLocationService,
    private readonly messenger: BookingMessengerService,
    private readonly settings: ClientNotificationSettingsService,
  ) {}

  /** What the client knows of the booking now: read before a write, whose own events change it. */
  async known(bookingId: string): Promise<KnownBooking | null> {
    return knownOf(await this.notices.find(bookingId));
  }

  /** The notice the booking just written leaves waiting for the client, `known` read before the write. */
  async expected(
    known: KnownBooking | null,
    booking: BookingNoticeBooking,
    at: Date,
  ): Promise<PendingNotice | null> {
    const type = noticeFor(known, booking, at);
    if (!type) return null;
    const soon = noticeCheckAt(at);
    const ways = await this.ways(booking, type, known, soon);
    // The bot tells it at night too.
    if (ways.channel === ClientNoticeChannel.TELEGRAM)
      return { type, sendAt: soon, ...ways };
    const { timezone } = await this.locations.profile(booking.locationId);
    return { type, sendAt: noticeSendAt(at, timezone), ...ways };
  }

  /** The notices waiting for the clients of these bookings, by booking id. */
  async pending(
    bookings: readonly PendingNoticeBooking[],
    now: Date,
  ): Promise<Map<string, PendingNotice>> {
    const rows = await this.notices.findMany(bookings.map(({ id }) => id));
    const result = new Map<string, PendingNotice>();
    for (const booking of bookings) {
      const row: BookingClientNotice | undefined = rows.get(booking.id);
      if (!row?.dueAt) continue;
      const known = knownOf(row);
      const type = noticeFor(known, booking, now);
      if (type)
        result.set(booking.id, {
          type,
          sendAt: row.dueAt,
          ...(await this.ways(booking, type, known, row.dueAt)),
        });
    }
    return result;
  }

  /** The switches of a session cancelled as a whole are those of a single cancellation here: the list does not know. */
  private async ways(
    booking: Omit<BookingNoticeBooking, 'updatedAt'>,
    type: BookingClientNoticeType,
    known: KnownBooking | null,
    at: Date,
  ): Promise<Pick<PendingNotice, 'channel' | 'email'>> {
    const [channel, settings] = await Promise.all([
      this.messenger.channel(booking, noticeSmsKind(type, false), known, at),
      this.settings.get(booking.locationId),
    ]);
    return {
      channel,
      email:
        Boolean(booking.clientEmail) &&
        noticeEmailIsOn(type, settings, channel),
    };
  }
}

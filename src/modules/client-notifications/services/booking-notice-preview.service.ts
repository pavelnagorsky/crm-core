import { Injectable } from '@nestjs/common';
import { BookingClientNotice } from '@prisma/client';
import { BookingNoticeBooking } from '../interfaces/booking-notice-booking.interface.js';
import { BookingNoticeSubject } from '../interfaces/booking-notice-subject.interface.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import { PendingNotice } from '../interfaces/pending-notice.interface.js';
import { noticeFor, noticeSendAt } from '../rules/booking-notice.rules.js';
import { knownOf } from '../rules/known-booking.rules.js';
import { BookingNoticeService } from './booking-notice.service.js';
import { SmsLocationService } from './sms-location.service.js';

/**
 * The notice for the API answers, worked out by the same rule the sender uses (`noticeFor`): what the
 * client knows against the booking. Nothing is written; `BookingNoticeScheduler` and
 * `BookingNoticeSender` do that when they handle the events, after the answer. Whether a channel is
 * switched on is not checked here, the sender does it.
 */
@Injectable()
export class BookingNoticePreviewService {
  constructor(
    private readonly notices: BookingNoticeService,
    private readonly locations: SmsLocationService,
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
    const { timezone } = await this.locations.profile(booking.locationId);
    return { type, sendAt: noticeSendAt(at, timezone) };
  }

  /** The notices waiting for the clients of these bookings, by booking id. */
  async pending(
    bookings: readonly (BookingNoticeSubject & { id: string })[],
    now: Date,
  ): Promise<Map<string, PendingNotice>> {
    const rows = await this.notices.findMany(bookings.map(({ id }) => id));
    const result = new Map<string, PendingNotice>();
    for (const booking of bookings) {
      const row: BookingClientNotice | undefined = rows.get(booking.id);
      if (!row?.dueAt) continue;
      const type = noticeFor(knownOf(row), booking, now);
      if (type) result.set(booking.id, { type, sendAt: row.dueAt });
    }
    return result;
  }
}

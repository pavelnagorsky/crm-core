import { BookingChannel, BookingClientNotice } from '@prisma/client';
import { servicesTotal } from '../../bookings/rules/booking-services-total.rules.js';
import { KnownMark } from '../services/booking-notice.service.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';

/** What the client knows by the row; null when there is no row or the client has not heard of the booking. */
export function knownOf(
  row: Pick<
    BookingClientNotice,
    'knownStatus' | 'knownStartAt' | 'knownTotal' | 'knownStaffIds'
  > | null,
): KnownBooking | null {
  if (!row?.knownStatus || !row.knownStartAt || !row.knownTotal) return null;
  return {
    status: row.knownStatus,
    startAt: row.knownStartAt,
    total: row.knownTotal,
    staffIds: row.knownStaffIds as string[] | null,
  };
}

/** The booking as it is now, as the client knows it once a message about it went (or none was needed). */
export function knownFrom(booking: NoticeBooking): KnownMark {
  return {
    status: booking.status,
    startAt: booking.startAt,
    total: servicesTotal(booking.items),
    staffIds: booking.items.map((item) => item.staffId),
    version: booking.version,
  };
}

/**
 * An online booking's first event tells what the client saw; until it is handled, nothing is known.
 * A booking from the waitlist keeps the channel the guest joined by, but the guest did not see it.
 */
export function awaitsClientCreation(
  booking: Pick<NoticeBooking, 'channel' | 'fromWaitlist'>,
  row: Pick<BookingClientNotice, 'knownVersion'>,
): boolean {
  return (
    booking.channel !== BookingChannel.MANUAL &&
    !booking.fromWaitlist &&
    row.knownVersion === null
  );
}

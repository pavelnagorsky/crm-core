import { MailingSkipReason } from '@prisma/client';
import { MailingSkipCheck } from '../interfaces/mailing-skip-check.interface.js';

const DAY_MS = 86_400_000;

/**
 * Why a mailing message is skipped, null when it goes out (docs/mailings-plan.md, section 4).
 * The client's own refusal first, then the brand's limits, then what the sending location lacks.
 */
export function mailingSkipReason(check: MailingSkipCheck): MailingSkipReason | null {
  if (check.optedOut) return MailingSkipReason.OPTED_OUT;
  if (check.banned) return MailingSkipReason.BANNED;
  if (check.futureBooking) return MailingSkipReason.HAS_FUTURE_BOOKING;
  if (check.recentlyMessaged) return MailingSkipReason.RECENTLY_MESSAGED;
  if (!check.smsReady) return MailingSkipReason.NO_SMS_SERVICE;
  if (!check.bookingPage) return MailingSkipReason.NO_BOOKING_PAGE;
  return null;
}

/**
 * The frequency cap: an earlier message going out after this moment is too close to a new one
 * going out at `sendAt`. «Not more often than once in 3 days»: a message exactly 3 days before
 * is fine.
 */
export function frequencySince(sendAt: Date, frequencyDays: number): Date {
  return new Date(sendAt.getTime() - frequencyDays * DAY_MS);
}

/** The latest earlier message of the client is within the frequency of a new one at `sendAt`. */
export function recentlyMessaged(
  lastSendAt: Date | null,
  sendAt: Date,
  frequencyDays: number,
): boolean {
  return lastSendAt !== null && lastSendAt > frequencySince(sendAt, frequencyDays);
}

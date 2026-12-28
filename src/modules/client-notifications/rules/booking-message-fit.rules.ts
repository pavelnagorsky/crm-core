import { BookingStatus, SmsMessageKind } from '@prisma/client';
import { SMS_CANCELLATION_KINDS } from '../constants/sms-default-texts.js';
import { SMS_REMINDED_STATUSES } from './sms-reminder.rules.js';

/** A message about a visit still says the truth, in any channel: the visit is ahead and its status is the one told. */
export function isStillTrue(
  booking: { status: BookingStatus; startAt: Date },
  statuses: readonly BookingStatus[],
  now: Date,
): boolean {
  return booking.startAt > now && statuses.includes(booking.status);
}

/** Statuses an SMS of this kind about a booking is true for. */
export function smsStatuses(kind: SmsMessageKind): readonly BookingStatus[] {
  if (SMS_CANCELLATION_KINDS.includes(kind)) return [BookingStatus.CANCELLED];
  return kind === SmsMessageKind.REMINDER
    ? SMS_REMINDED_STATUSES
    : [BookingStatus.CONFIRMED];
}

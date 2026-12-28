import { BookingStatus, SmsMessageKind } from '@prisma/client';
import { BookingEventSmsKind } from '../../interfaces/booking-event-sms-kind.type.js';

export interface VisitMessageRule {
  /** The booking has one of them, or the message is out of date. */
  statuses: readonly BookingStatus[];
  /** The SMS that says the same when Telegram fails; null: there is none. */
  sms: BookingEventSmsKind | typeof SmsMessageKind.REMINDER | null;
  /** The person did it here and has seen it: a failure needs no other way. */
  isOwnStep?: true;
}

import { BookingStatus } from '@prisma/client';

/** The pg-boss queue of the domain events client notifications react to. */
export const CLIENT_NOTIFICATIONS_EVENTS_QUEUE = 'client-notifications.events';

/** The pg-boss queue that cancels client emails a booking change made stale. */
export const CLIENT_PENDING_EMAILS_QUEUE = 'client-notifications.pending-emails';

/** Subject type of `SmsMessageFailed`. */
export const SMS_MESSAGE_SUBJECT = 'SMS_MESSAGE';

/** Bookings that still hold their slot: a notice of a new or moved visit needs one. */
export const NOTICE_ACTIVE_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

import { BookingStatus } from '@prisma/client';

/** The pg-boss queue of the domain events client notifications react to. */
export const CLIENT_NOTIFICATIONS_EVENTS_QUEUE = 'client-notifications.events';

/** The pg-boss queue that cancels client emails a booking change made stale. */
export const CLIENT_PENDING_EMAILS_QUEUE =
  'client-notifications.pending-emails';

/** Subject type of `SmsMessageFailed`. */
export const SMS_MESSAGE_SUBJECT = 'SMS_MESSAGE';

/** Bookings that still hold their slot: a notice of a new or moved visit needs one. */
export const NOTICE_ACTIVE_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

/** The pg-boss queue that keeps the pending notice of a staff change in step with booking events. */
export const CLIENT_BOOKING_NOTICE_QUEUE =
  'client-notifications.booking-notice';

/** The pg-boss queue that sends a pending notice once its undo window passed. */
export const CLIENT_BOOKING_NOTICE_DUE_QUEUE =
  'client-notifications.booking-notice-due';

/** The pg-boss queue (and the inbox consumer) of the series events the client is told about in one message. */
export const CLIENT_SERIES_NOTICES_QUEUE = 'client-notifications.group-series';

/** The pg-boss queue that keeps the reminder row of a booking in step with booking events. */
export const CLIENT_BOOKING_REMINDER_QUEUE =
  'client-notifications.booking-reminder';

/** The pg-boss queue that sends a reminder at its moment. */
export const CLIENT_BOOKING_REMINDER_DUE_QUEUE =
  'client-notifications.booking-reminder-due';

/** The pg-boss queue that tells by SMS what the bot of a salon could not deliver. */
export const CLIENT_BOT_FALLBACK_QUEUE = 'client-notifications.bot-fallback';

/** The pg-boss queue that gives a new location its first reminders. */
export const CLIENT_DEFAULT_REMINDERS_QUEUE =
  'client-notifications.default-reminders';

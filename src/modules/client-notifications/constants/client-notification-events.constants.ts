import { BookingStatus } from '@prisma/client';

/** The pg-boss queue of the domain events client notifications react to. */
export const CLIENT_NOTIFICATIONS_EVENTS_QUEUE = 'client-notifications.events';

/** Marks of handled events are kept as long as the events themselves. */
export const HANDLED_EVENT_RETENTION_DAYS = 30;

/** Subject type of `SmsMessageFailed`. */
export const SMS_MESSAGE_SUBJECT = 'SMS_MESSAGE';

/** Bookings that still hold their slot: a notice of a new or moved visit needs one. */
export const NOTICE_ACTIVE_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

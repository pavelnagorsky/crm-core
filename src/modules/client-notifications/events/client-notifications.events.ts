import { SmsMessageKind } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** An SMS to a client finally failed (no more retries). Test SMS do not publish it. */
export const SmsMessageFailed = defineDomainEvent<{
  smsMessageId: string;
  kind: SmsMessageKind;
  bookingId: string | null;
}>('sms.message-failed');

/**
 * A delayed event (`deliverAt` = `sendAt`): the undo window of the pending notice of a booking
 * passed. Only the event whose `sendAt` the notice still has sends it; a later change publishes
 * another one. Actor SYSTEM, subject BOOKING.
 */
export const BookingNoticeDue = defineDomainEvent<{
  bookingId: string;
  /** ISO. */
  sendAt: string;
}>('client-notifications.booking-notice-due');

/**
 * A delayed event (`deliverAt` = `sendAt`): the next SMS reminder of a booking is due. Only the
 * event whose `sendAt` the booking's reminder row still has sends; a change of the visit publishes
 * another one. Actor SYSTEM, subject BOOKING.
 */
export const BookingReminderDue = defineDomainEvent<{
  bookingId: string;
  /** ISO. */
  sendAt: string;
}>('client-notifications.booking-reminder-due');

import { BookingSmsOutlook } from '../../client-notifications/interfaces/booking-sms-outlook.interface.js';
import { ClientChangePolicy } from '../../bookings/interfaces/client-change-policy.interface.js';
import { ClientBookingChannel } from './client-booking-channel.interface.js';
import { ClientBookingReviewContext } from './client-booking-review-context.interface.js';

/** What the guest booking screen needs besides the booking itself. */
export interface ClientBookingViewContext {
  policy: ClientChangePolicy;
  review: ClientBookingReviewContext;
  /** Visits of upcoming bookings by abonement counter id. */
  heldVisits: ReadonlyMap<string, number>;
  channel: ClientBookingChannel;
  sms: BookingSmsOutlook;
  now: Date;
}

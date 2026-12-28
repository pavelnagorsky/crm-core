import { BookingSmsOutlook } from '../../client-notifications/interfaces/booking-sms-outlook.interface.js';
import { ClientChangePolicy } from '../../bookings/interfaces/client-change-policy.interface.js';
import { ClientBookingMailings } from './client-booking-mailings.interface.js';
import { ClientBookingChannel } from './client-booking-channel.interface.js';
import { ClientBookingReviewContext } from './client-booking-review-context.interface.js';

/** What the guest booking screen needs besides the booking itself. */
export interface ClientBookingViewContext {
  policy: ClientChangePolicy;
  review: ClientBookingReviewContext;
  /** Visits of upcoming bookings by abonement counter id. */
  heldVisits: ReadonlyMap<string, number>;
  channel: ClientBookingChannel;
  /** The page «Мои записи» of the client is at. */
  guestPageSlug: string | null;
  sms: BookingSmsOutlook;
  /** The short link of the booking with the scheme, `https://klendo.by/v/Ab3dE7k`. */
  shortUrl: string;
  mailings: ClientBookingMailings | null;
  /** The booking still has the seats its session's waitlist gave it: moved elsewhere, it does not. */
  inWaitlistSession: boolean;
  now: Date;
}

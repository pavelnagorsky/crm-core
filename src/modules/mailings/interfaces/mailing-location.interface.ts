import { BookingPageLink } from '../../booking-channels/interfaces/booking-page-link.interface.js';

/** An active location of the brand as mailings see it. */
export interface MailingLocation {
  id: string;
  name: string;
  timezone: string;
  currency: string;
  /** SMS can go out: an ACTIVE connection with a sender name. */
  smsReady: boolean;
  /** The published page links lead to (its own, else the network page) and the path; null without one. */
  page: BookingPageLink | null;
}

import { PublishedPageRef } from '../../booking-channels/interfaces/published-page-ref.interface.js';

/** An active location of the brand as mailings see it. */
export interface MailingLocation {
  id: string;
  name: string;
  timezone: string;
  currency: string;
  /** SMS can go out: an ACTIVE connection with a sender name. */
  smsReady: boolean;
  /** The published booking page links lead to; null without one. */
  page: PublishedPageRef | null;
}

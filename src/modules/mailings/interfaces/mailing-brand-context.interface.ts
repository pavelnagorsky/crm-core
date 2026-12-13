import { MailingLocation } from './mailing-location.interface.js';

/** A brand as mailings see it: its active locations, the oldest first. */
export interface MailingBrandContext {
  brandId: string;
  locations: MailingLocation[];
  /** Zone of the first location: the brand clock for its days and the schedule fallback. */
  timezone: string;
  /** Currency of the first location: money of the brand reports. */
  currency: string;
}

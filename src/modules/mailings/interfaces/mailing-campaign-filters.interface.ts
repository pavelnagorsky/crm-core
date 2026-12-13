import { MailingFutureBookingFilter } from '../enums/mailing-future-booking-filter.enum.js';

/** Who a one-off mailing goes to (docs/mailings-api.md, section 3.6); stored as JSON. */
export interface MailingCampaignFilters {
  /** Location of the last visit; empty - all. */
  locationIds: string[];
  /** Had a completed visit with one of them. */
  staffIds: string[];
  /** Had a completed visit with one of them. */
  serviceIds: string[];
  /** YYYY-MM-DD, the day of the last visit in the zone of its location. */
  lastVisitFrom: string | null;
  lastVisitTo: string | null;
  futureBooking: MailingFutureBookingFilter;
  /** 1..12. */
  birthMonth: number | null;
  /** Bonus program levels; a client without a level is on the first one. */
  levelIds: string[];
  /** Bonuses burn in the next 30 days. */
  bonusesExpiring: boolean;
  /** An active abonement with 1 visit left or ending in 14 days or less. */
  abonementEnding: boolean;
}

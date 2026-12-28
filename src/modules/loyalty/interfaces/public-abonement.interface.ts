/** An abonement of a client as online booking shows it (docs/loyalty-stage3-api.md, section 9). */
export interface PublicAbonement {
  name: string;
  /** Free visits on the counters that work at the asked locations: balance minus the held ones. */
  remaining: number;
  /** Visits of those counters held by upcoming bookings. */
  reserved: number;
  /** Visits sold on those counters. */
  total: number;
  /** Last day `YYYY-MM-DD`; null while the term has not started. */
  validUntil: string | null;
  /** Last day of the freeze that covers today; null when it is not frozen. */
  frozenUntil: string | null;
  /** Services of those locations the abonement covers, by name. */
  services: string[];
  /** Which of the asked locations it works at. */
  locationIds: string[];
}

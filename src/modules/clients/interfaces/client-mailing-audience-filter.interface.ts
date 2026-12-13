/** The filters of a one-off mailing that the client and its activity answer. */
export interface ClientMailingAudienceFilter {
  /** Location of the last visit; empty - any. */
  locationIds: readonly string[];
  /** YYYY-MM-DD, the last visit day in the zone of its location. */
  lastVisitFrom: string | null;
  lastVisitTo: string | null;
  /** 1..12. */
  birthMonth: number | null;
}

export interface ClientCohortRange {
  brandId: string;
  from: Date;
  to: Date;
  /**
   * Only the visits made at these locations are counted. A visit is still new or returning by the client's
   * history across the whole brand: a client of another location who comes here the first time is returning.
   */
  locationIds?: string[];
}

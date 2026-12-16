/** What already exists when a booking page is created. */
export interface PageLimitFacts {
  /** The location of the route has its own page (`LOCATION` scope). */
  ownPageExists: boolean;
  /** The brand has a network page with an active anchor. */
  networkPageExists: boolean;
}

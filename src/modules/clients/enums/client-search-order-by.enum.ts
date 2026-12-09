export enum ClientSearchOrderBy {
  FIRST_NAME = 'firstName',
  LAST_NAME = 'lastName',
  CREATED_AT = 'createdAt',
  /** Completed visits. */
  VISITS = 'visits',
  /** Clients without visits last in both directions. */
  LAST_VISIT_AT = 'lastVisitAt',
  /** Clients without a future booking last in both directions. */
  NEXT_BOOKING_AT = 'nextBookingAt',
  /** Spent in `currency`; clients with nothing in it last in both directions. */
  SPEND = 'spend',
  /** The nearest birthday from `today` first (ascending); clients without a birth date last. */
  BIRTHDAY = 'birthday',
}

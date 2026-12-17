/** Why an abonement of the client does not pay for a line (docs/loyalty-stage3-api.md, section 5). */
export enum AbonementUnusableReason {
  /** Every visit of the counter is spent or held by other bookings. */
  NO_FREE_VISITS = 'NO_FREE_VISITS',
  /**
   * A guest's line of a company booking (QuoteLineRequest.clientShare false): the abonement of
   * the contact pays only for the contact's own line.
   */
  NOT_CLIENT_SHARE = 'NOT_CLIENT_SHARE',
  /** The staff member's level is not one of the abonement levels. */
  LEVEL = 'LEVEL',
  /** The visit day falls on a freeze. */
  FROZEN = 'FROZEN',
  /** The visit day is after the last day of the abonement. */
  ENDS_BEFORE = 'ENDS_BEFORE',
  /**
   * Only in 409 ABONEMENT_NOT_APPLICABLE: the service is not in the abonement, the line is part
   * of a fixed-price bundle, or the client has no such active abonement.
   */
  NOT_COVERED = 'NOT_COVERED',
}

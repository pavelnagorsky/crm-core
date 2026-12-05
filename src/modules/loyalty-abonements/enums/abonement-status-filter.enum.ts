/** Status filter of the list: the stored statuses and the derived ones. */
export enum AbonementStatusFilter {
  ACTIVE = 'ACTIVE',
  USED = 'USED',
  EXPIRED = 'EXPIRED',
  VOIDED = 'VOIDED',
  /** ACTIVE with at most 14 days left in the zone of the account. */
  EXPIRING = 'EXPIRING',
  /** ACTIVE whose term has not started (ON_FIRST_VISIT before the first visit). */
  NOT_STARTED = 'NOT_STARTED',
  /** ACTIVE with a freeze over today in the zone of the account. */
  FROZEN = 'FROZEN',
}

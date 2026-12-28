/** The subscription of a business in one word. */
export enum PlatformSubscriptionMark {
  NONE = 'NONE',
  TRIAL = 'TRIAL',
  /** Paid with money, during the trial too. */
  PAYING = 'PAYING',
  /** The access holds on a gift. */
  GIFTED = 'GIFTED',
  GRACE = 'GRACE',
  EXPIRED = 'EXPIRED',
  SUSPENDED = 'SUSPENDED',
}

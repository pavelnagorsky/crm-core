export enum OnlineDeclineReason {
  INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS',
  CARD_EXPIRED = 'CARD_EXPIRED',
  CARD_INVALID = 'CARD_INVALID',
  AUTHENTICATION_FAILED = 'AUTHENTICATION_FAILED',
  LIMIT_EXCEEDED = 'LIMIT_EXCEEDED',
  /** The bank or the provider could not answer now. */
  TEMPORARY = 'TEMPORARY',
  /** Our shop is set up wrong: an administrator has to look. */
  CONFIGURATION = 'CONFIGURATION',
  DECLINED = 'DECLINED',
}

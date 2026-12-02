/** Why an SMS service refused a request, the same for every service. */
export enum SmsErrorCode {
  AUTH_FAILED = 'AUTH_FAILED',
  NO_MONEY = 'NO_MONEY',
  BAD_PHONE = 'BAD_PHONE',
  BAD_SENDER = 'BAD_SENDER',
  BLOCKED = 'BLOCKED',
  /** The service did not answer or asked to come back later. */
  UNAVAILABLE = 'UNAVAILABLE',
  OTHER = 'OTHER',
}

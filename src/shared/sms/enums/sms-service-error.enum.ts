/**
 * The SMS service refuses every message of the account, not one number: staff must fix the
 * connection. The values are those of SmsErrorCode.
 */
export enum SmsServiceError {
  AUTH_FAILED = 'AUTH_FAILED',
  NO_MONEY = 'NO_MONEY',
  BLOCKED = 'BLOCKED',
  BAD_SENDER = 'BAD_SENDER',
}

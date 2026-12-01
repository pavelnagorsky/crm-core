/** A code stored under the limits; the SMS itself goes out after the transaction. */
export interface PhoneCodeToSend {
  smsId: string;
  verificationId: string;
  code: string;
  /** SMS of the platform in the last 24 hours, this one included. */
  platformCount: number;
}

export interface SmsBalance {
  /** Messages left; null when the service does not count them. */
  sms: number | null;
  /** Money left as a decimal string; null when unknown. */
  money: string | null;
}

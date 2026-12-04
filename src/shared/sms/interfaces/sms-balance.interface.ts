export interface SmsBalance {
  /** Messages left; null when the service does not count them. */
  sms: number | null;
  /** Money left as a decimal string; null when unknown. */
  money: string | null;
  /**
   * What is left, as the service reports it, in its own unit (SMS-Assistent credits, Rocket
   * money); a decimal string, null when unknown. The unit is not converted: it is only compared
   * with itself over the days.
   */
  credits: string | null;
}

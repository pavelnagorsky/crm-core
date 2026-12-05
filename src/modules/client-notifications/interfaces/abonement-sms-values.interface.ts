/** Values of an SMS about an abonement, already formatted: see SMS_ABONEMENT_TEXT_VARIABLES. */
export interface AbonementSmsValues {
  /** Name of the abonement. */
  name: string;
  /** Free visits with the noun: `3 визита`. */
  visits: string;
  /** `ДД.ММ.ГГГГ`. */
  validUntil: string;
  /** Link to the booking page of the location; empty when it has none. */
  link: string;
}

/** What the email about an expiring abonement shows. Dates are formatted: `24 мая 2027`. */
export interface AbonementEmailData {
  /** The location the email is sent from: its brand name and logo. */
  locationId: string;
  /** The abonement; the mark that a one-off email went. */
  accountId: string;
  recipientFirstName: string | null;
  abonementName: string;
  /** Free visits with the noun: `3 визита`. */
  remaining: string;
  validUntil: string;
  /** Names of the locations it works at. */
  validAtLocations: string[];
  /** Booking page of the sale location; null without one: no button. */
  link: string | null;
}

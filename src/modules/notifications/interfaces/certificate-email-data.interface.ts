/** What an email about a gift certificate shows. Amounts and dates are formatted: `40 BYN`, `24 мая 2027`. */
export interface CertificateEmailData {
  /** The location the email is sent from: its brand name and logo. */
  locationId: string;
  /** The certificate; the mark that a one-off email went. */
  accountId: string;
  /** Null for a link sent to an address that belongs to no client. */
  recipientFirstName: string | null;
  certificateName: string;
  /** The face value or the sum of the payment. */
  amount: string;
  balance: string;
  /** Nothing is left: the payment email thanks instead of pointing at the balance. */
  usedUp: boolean;
  validUntil: string;
  /** `K7M-4QX2`. */
  code: string;
  /** The full link to the public page of the certificate. */
  link: string;
  /** Names of the locations it is valid at; null: at all of them. */
  validAtLocations: string[] | null;
}

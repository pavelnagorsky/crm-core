/** Real values of the location for the worst-case length of a text. */
export interface SmsLengthContext {
  /** Brand name. */
  salon: string;
  address: string | null;
  locationPhone: string | null;
  /** Longest name of an active staff member of the location. */
  longestStaff: string;
  /** A short link of the real length: `klendo.by/v/Ab3dE7k`. */
  link: string;
  /**
   * The booking link of the location for `{link}` of abonement and bonus texts, of the real length:
   * `klendo.by/b/salon` or `klendo.by/b/network/centr`; the short link sample without a page.
   */
  bookingPageLink: string;
  /** A link to the public page of a certificate of the real length: `https://klendo.by/c/Ab3dE7kLmNp`. */
  certificateLink: string;
  /** Currency of the location: `{amount}` and `{balance}` carry it. */
  currency: string;
}

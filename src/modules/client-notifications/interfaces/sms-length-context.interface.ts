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
}

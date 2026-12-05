/** Where a notice about a certificate goes, and from which location. */
export interface NoticeTarget {
  phone: string | null;
  email: string | null;
  /** The client the address belongs to, for the greeting and the SMS log. */
  clientFirstName: string | null;
  clientName: string | null;
  /** The location the notice goes from: its connection, brand name and logo. */
  locationId: string;
}

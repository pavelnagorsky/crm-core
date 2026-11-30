/** What a row of a history list opens: a booking when it has one, an order otherwise. */
export interface ClientHistoryOpenTarget {
  locationId: string;
  bookingId: string | null;
  /** Staff of the booking when already known, so that they are not read again. */
  staffIds?: readonly string[];
}

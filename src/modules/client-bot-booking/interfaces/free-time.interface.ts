/** A time that may be booked, as a button shows it. */
export interface FreeTime {
  /** HH:mm in the location timezone. */
  time: string;
  /** Decimal string. */
  price: string;
  /** Assigned masters, one per line of the visit; a class has one. */
  staffIds: string[];
  /** Who does it, once each; places go without names. */
  staffNames: string[];
  /** A class and its free seats. */
  session: { id: string; seatsLeft: number } | null;
}

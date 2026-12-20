/** A day of the online schedule of group sessions. */
export interface PublicGroupSessionDate {
  /** YYYY-MM-DD in the location timezone. */
  date: string;
  /** Some session of the day has a free seat. */
  hasSeats: boolean;
}

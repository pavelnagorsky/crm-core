/** What a stretch of time adds to the load. */
export interface LoadAmount {
  capacityMinutes: number;
  bookedMinutes: number;
  /** The part of the capacity that is group sessions, with their seats. */
  sessionMinutes: number;
  seats: number;
  seatsTaken: number;
}

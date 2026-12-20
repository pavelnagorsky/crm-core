/** Where a booking could go: another start, and for a participant of a group another session. */
export interface BookingMoveTarget {
  startAt: Date;
  /** The session decides its staff member and length; missing - they stay. */
  session?: { staffId: string; endAt: Date };
}

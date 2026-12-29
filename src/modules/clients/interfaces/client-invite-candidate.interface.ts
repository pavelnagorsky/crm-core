/** A client who may be invited, and what is known about their visits. */
export interface ClientInviteCandidate {
  id: string;
  firstName: string;
  lastName: string;
  visitsCount: number;
  /** Calendar day of the location, YYYY-MM-DD. */
  lastVisitDay: string;
  avgIntervalDays: number | null;
  favouriteStaffId: string | null;
  lastStaffId: string | null;
}

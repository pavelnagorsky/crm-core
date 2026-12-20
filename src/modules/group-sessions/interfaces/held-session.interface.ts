/** A scheduled session: it holds the time of its staff member whole. */
export interface HeldSession {
  id: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
  serviceTitle: string;
}

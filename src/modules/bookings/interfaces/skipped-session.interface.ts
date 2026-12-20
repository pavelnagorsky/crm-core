/** A session a member was not booked for, with the error code. */
export interface SkippedSession {
  sessionId: string;
  startAt: Date;
  reason: string;
}

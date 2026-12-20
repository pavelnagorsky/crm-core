/** A booking made for a member in one session. */
export interface MemberSessionBooking {
  bookingId: string;
  sessionId: string;
  startAt: Date;
  byAbonement: boolean;
}

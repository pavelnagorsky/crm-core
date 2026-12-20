/** Seats of a permanent member in one session of their series. */
export interface MemberSeat {
  memberId: string;
  clientId: string;
  partySize: number;
  sessionId: string;
  allowOverbook: boolean;
  notifyClient: boolean;
}

/** A session staff can move a participant booking to, with its seats now. */
export interface StaffMoveSession {
  id: string;
  staffId: string;
  staffName: string;
  startAt: Date;
  endAt: Date;
  seats: number;
  seatsTaken: number;
}

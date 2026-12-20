/** A group session in the load: its time weighs by the seats taken. */
export interface SessionLoad {
  staffId: string;
  startAt: Date;
  endAt: Date;
  seats: number;
  seatsTaken: number;
}

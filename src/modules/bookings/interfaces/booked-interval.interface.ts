/** A booking item that holds its staff member's time: the visit is not cancelled or deleted. */
export interface BookedInterval {
  id: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
  serviceTitle: string;
}

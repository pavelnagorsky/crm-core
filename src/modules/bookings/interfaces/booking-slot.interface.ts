export interface BookingSlot {
  /** The booking item when it already exists (a move or restore): it does not block itself. */
  id?: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
}

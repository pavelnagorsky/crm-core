/** A visit of one staff member inside a block. */
export interface BlockConflictView {
  bookingId: string;
  number: number;
  startAt: Date;
  endAt: Date;
  clientName: string;
  staffId: string;
  staffName: string;
}

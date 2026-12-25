import { StaffKind } from '@prisma/client';
import { DayBoardBooking } from './day-board-booking.interface.js';

/** The day of one person or place of a location; times are location time. */
export interface DayBoardStaff {
  id: string;
  name: string;
  kind: StaffKind;
  /** Null: no shift. */
  shift: { from: string; to: string } | null;
  bookings: DayBoardBooking[];
  free: { from: string; to: string }[];
}

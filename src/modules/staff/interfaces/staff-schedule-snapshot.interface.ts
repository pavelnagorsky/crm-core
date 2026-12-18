import { ShiftRow } from './shift-row.interface.js';

/** Stored shifts of the active staff over the booking window, for slot lists. */
export interface StaffScheduleSnapshot {
  timezone: string;
  /** YYYY-MM-DD, the location's today when it was read. */
  coveredFrom: string;
  coveredTo: string;
  shifts: ShiftRow[];
}

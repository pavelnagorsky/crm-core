import { WorkShift } from '../../staff/interfaces/work-shift.interface.js';

/** What else sets the grid of a calendar view besides the shifts of its days. */
export interface CalendarViewBoundsInput {
  /** Shifts of the location around the view, used when its days have none. */
  nearbyShifts: WorkShift[];
  /** Visits in the view: the grid always shows them. */
  visits: readonly { startAt: Date; endAt: Date }[];
  timezone: string;
}

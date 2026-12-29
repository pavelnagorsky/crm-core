import { DayBoardShift } from './day-board-shift.interface.js';
import { DayBoardStaff } from './day-board-staff.interface.js';

/** One day of a location, person by person: people first, then rooms and tables. */
export interface DayBoard {
  day: string;
  staff: DayBoardStaff[];
  /** The next shift of one person who has none this day, within two weeks. */
  nextShift: DayBoardShift | null;
}

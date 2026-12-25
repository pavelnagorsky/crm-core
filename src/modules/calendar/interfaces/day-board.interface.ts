import { DayBoardStaff } from './day-board-staff.interface.js';

/** One day of a location, person by person: people first, then rooms and tables. */
export interface DayBoard {
  day: string;
  staff: DayBoardStaff[];
}

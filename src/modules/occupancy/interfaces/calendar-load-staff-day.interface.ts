import { CalendarLoadWindow } from './calendar-load-window.interface.js';

export interface CalendarLoadStaffDay {
  staffId: string;
  shiftStart: string | null;
  shiftEnd: string | null;
  workMinutes: number;
  busyMinutes: number;
  loadPercent: number;
  sessionCount: number;
  sessionMinutes: number;
  seats: number;
  seatsTaken: number;
  freeWindows: CalendarLoadWindow[];
}

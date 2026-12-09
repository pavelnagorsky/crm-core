import { CalendarLoadWindow } from './calendar-load-window.interface.js';

export interface CalendarLoadStaffDay {
  staffId: string;
  shiftStart: string | null;
  shiftEnd: string | null;
  workMinutes: number;
  busyMinutes: number;
  loadPercent: number;
  freeWindows: CalendarLoadWindow[];
}

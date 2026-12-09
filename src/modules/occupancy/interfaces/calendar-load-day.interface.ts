import { CalendarLoadStaffDay } from './calendar-load-staff-day.interface.js';

export interface CalendarLoadDay {
  date: string;
  workMinutes: number;
  busyMinutes: number;
  loadPercent: number;
  bookingCount: number;
  servicesTotal: number | null;
  freeMinutesFromNow: number;
  longestWindow: number;
  staff: CalendarLoadStaffDay[];
}

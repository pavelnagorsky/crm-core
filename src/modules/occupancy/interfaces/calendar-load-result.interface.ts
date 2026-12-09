import { CalendarLoadDay } from './calendar-load-day.interface.js';

export interface CalendarLoadResult {
  from: string;
  to: string;
  timezone: string;
  days: CalendarLoadDay[];
}

import { HoursDay } from './hours-day.interface.js';

/** Special hours on dates; a weekday without a day is closed. */
export interface HoursOverride {
  id: string;
  /** YYYY-MM-DD. */
  dateFrom: string;
  /** YYYY-MM-DD, inclusive; null - open-ended. */
  dateTo: string | null;
  label: string | null;
  /** ISO instant: the newer of two equal overrides wins. */
  createdAt: string;
  days: HoursDay[];
}

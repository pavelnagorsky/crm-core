import { HoursDay } from './hours-day.interface.js';

/** Special hours as written: checked, in minutes. */
export interface HoursOverrideInput {
  dateFrom: string;
  dateTo: string | null;
  label: string | null;
  days: HoursDay[];
}

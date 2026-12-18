import { HoursDayText } from './hours-day-text.interface.js';

/** Special hours as the API takes them. */
export interface HoursOverrideText {
  dateFrom: string;
  dateTo?: string | null;
  label?: string | null;
  days: HoursDayText[];
}

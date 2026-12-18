import { HoursDay } from './hours-day.interface.js';

/** Special hours a guest sees: dates and days, without the salon's own label. */
export interface PublicHoursOverride {
  dateFrom: string;
  dateTo: string | null;
  days: HoursDay[];
}

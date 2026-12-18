import { HoursDayText } from './hours-day-text.interface.js';
import { HoursOverrideText } from './hours-override-text.interface.js';

/** One edit as the API takes it, before the checks of the save. */
export type HoursChangeInput =
  | { week: HoursDayText[] }
  | { override: HoursOverrideText & { id?: string } }
  | { deleteOverrideId: string };

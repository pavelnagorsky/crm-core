import { HoursDay } from './hours-day.interface.js';
import { PublicHoursOverride } from './public-hours-override.interface.js';

/** The week and the special hours that touch the booking window. */
export interface LocationPublicHours {
  week: HoursDay[];
  overrides: PublicHoursOverride[];
}

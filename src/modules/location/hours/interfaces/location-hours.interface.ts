import { HoursDay } from './hours-day.interface.js';
import { HoursOverride } from './hours-override.interface.js';

/** The usual week and every special hours of a location (docs/resources-rental-tech.md, 4.1). */
export interface LocationHours {
  week: HoursDay[];
  overrides: HoursOverride[];
}

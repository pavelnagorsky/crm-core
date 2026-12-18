import { HoursDay } from './hours-day.interface.js';
import { HoursOverrideInput } from './hours-override-input.interface.js';

/** One edit of the hours: the week, one special hours (new without `id`) or the removal of one. */
export type HoursChange =
  | { week: HoursDay[] }
  | { override: HoursOverrideInput & { id?: string } }
  | { deleteOverrideId: string };

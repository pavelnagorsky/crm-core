import { HoursConflict } from './hours-conflict.interface.js';

export interface HoursConflictsResult {
  /** Visits affected. */
  total: number;
  /** The first of them by time. */
  items: HoursConflict[];
}

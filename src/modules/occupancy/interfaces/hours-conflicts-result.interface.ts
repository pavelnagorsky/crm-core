import { HoursConflict } from './hours-conflict.interface.js';
import { HoursSessionConflict } from './hours-session-conflict.interface.js';

export interface HoursConflictsResult {
  /** Visits affected. */
  total: number;
  /** The first of them by time. */
  items: HoursConflict[];
  /** Group sessions on the days the edit closes. */
  sessionTotal: number;
  sessions: HoursSessionConflict[];
}

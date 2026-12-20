import { GroupSessionScope } from '../enums/group-session-scope.enum.js';

/** What an edit asks for; an absent field stays as it is. */
export interface SessionChange {
  scope: GroupSessionScope;
  /** Minutes from local midnight; the day of each session is kept. */
  startMinute?: number;
  durationMinutes?: number;
  staffId?: string;
  seats?: number;
  /** FOLLOWING only: ISO weekdays. */
  weekdays?: readonly number[];
  /** FOLLOWING only: the last day, YYYY-MM-DD; null - no end date. */
  endsOn?: string | null;
}

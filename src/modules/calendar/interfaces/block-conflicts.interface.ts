import { BlockVisitConflicts } from './block-visit-conflicts.interface.js';
import { CalendarSessionView } from './calendar-session-view.interface.js';

/** Everything a block would cover: visits, and group sessions as sessions. */
export interface BlockConflicts extends BlockVisitConflicts {
  /** The first sessions by start time, up to `BLOCK_CONFLICTS_MAX_ITEMS`. */
  sessions: CalendarSessionView[];
  sessionTotal: number;
}

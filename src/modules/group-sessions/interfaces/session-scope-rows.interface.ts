import { GroupSeries, GroupSession } from '@prisma/client';

/** The session an action started from, its series and every session the action takes. */
export interface SessionScopeRows {
  session: GroupSession;
  series: GroupSeries | null;
  /** By start time; scheduled and not started. */
  sessions: GroupSession[];
}

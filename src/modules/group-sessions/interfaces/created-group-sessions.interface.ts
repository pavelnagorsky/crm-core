import { GroupSession } from '@prisma/client';

export interface CreatedGroupSessions {
  /** By start time, never empty. */
  sessions: GroupSession[];
  seriesId: string | null;
  /** Days of the rule the series skips because the location is closed, YYYY-MM-DD. */
  closedDates: string[];
}

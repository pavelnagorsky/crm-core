import { Prisma } from '@prisma/client';

/** The days a new session or series takes now. */
export interface SessionPlan {
  /** YYYY-MM-DD, never empty. */
  dates: string[];
  closedDates: string[];
  /** The rule to save; null for one session. */
  rule: Pick<
    Prisma.GroupSeriesUncheckedCreateInput,
    'startsOn' | 'endsOn' | 'generatedUntil'
  > & { weekdays: number[] } | null;
}

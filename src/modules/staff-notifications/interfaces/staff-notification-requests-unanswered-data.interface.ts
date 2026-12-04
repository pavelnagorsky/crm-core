import { StaffNotificationKind } from '@prisma/client';

/** Requests of the day still pending when their time passed, those the reader follows. */
export interface StaffNotificationRequestsUnansweredData {
  kind: typeof StaffNotificationKind.REQUESTS_UNANSWERED;
  /** Location calendar day, `YYYY-MM-DD`. */
  day: string;
  count: number;
  /** «Анна К.» of the first requests by time, up to 3; requests without a name are skipped. */
  clientNames: string[];
}

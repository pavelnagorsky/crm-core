import { GroupSession } from '@prisma/client';

/** What the pay of the trainer for a session is counted from. */
export interface SessionForPayroll extends Pick<
  GroupSession,
  'id' | 'locationId' | 'staffId' | 'startAt' | 'status'
> {
  service: { title: string };
}

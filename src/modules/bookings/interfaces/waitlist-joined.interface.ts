import { GroupWaitlistEntry } from '@prisma/client';

/** A guest in the waitlist, as the join answers. */
export interface WaitlistJoined {
  entry: GroupWaitlistEntry;
  /** Place in line, from 1. */
  position: number;
}

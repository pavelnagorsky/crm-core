import { GroupWaitlistEntry } from '@prisma/client';

/** A guest of the waitlist becomes a booking (docs/companies-groups-tech.md, 8.2). */
export interface WaitlistSeat {
  entry: GroupWaitlistEntry;
  /**
   * The system books strictly the first in line before the cutoff; staff pick anyone before the
   * session starts.
   */
  inTurn: boolean;
}

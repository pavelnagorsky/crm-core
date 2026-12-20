import { Prisma } from '@prisma/client';

export interface AvailabilityLoadRequest {
  locationId: string;
  timezone: string;
  staffIds: readonly string[];
  /** First and last local date (YYYY-MM-DD) of the range, inclusive. */
  from: string;
  to: string;
  /** Booking items of the visit being moved or restored: they do not block it. */
  excludeItemIds?: readonly string[];
  /**
   * The re-check under the staff-day slot locks reads inside the write transaction, without
   * the shift cache, so it sees what a concurrent booking committed.
   */
  tx?: Prisma.TransactionClient;
  /**
   * Reads the shifts straight from the database instead of the schedule cache: a check of one
   * day for a few staff needs one query, not the location settings plus the cached window.
   */
  freshShifts?: boolean;
  /** Group sessions being moved: they do not block themselves. */
  excludeSessionIds?: readonly string[];
}

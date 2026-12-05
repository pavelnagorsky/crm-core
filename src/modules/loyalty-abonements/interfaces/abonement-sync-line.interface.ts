import { LoyaltyEntryKind } from '@prisma/client';

/** A VISIT or VISIT_REVERSAL line of a booking item. */
export interface AbonementSyncLine {
  bookingItemId: string;
  accountId: string;
  kind: LoyaltyEntryKind;
}

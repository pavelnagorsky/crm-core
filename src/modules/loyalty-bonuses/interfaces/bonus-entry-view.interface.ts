import { Prisma } from '@prisma/client';

export const BONUS_ENTRY_INCLUDE = {
  location: { select: { id: true, name: true } },
  purchase: true,
  referredClient: { select: { id: true, firstName: true, lastName: true } },
} as const satisfies Prisma.LoyaltyEntryInclude;

/** A line of the bonus journal with what it shows: the location, the purchase and its line titles. */
export interface BonusEntryView {
  row: Prisma.LoyaltyEntryGetPayload<{ include: typeof BONUS_ENTRY_INCLUDE }>;
  /** Titles of the confirmed lines of the purchase; empty without a purchase. */
  titles: string[];
}

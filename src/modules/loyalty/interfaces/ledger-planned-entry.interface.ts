import { Prisma } from '@prisma/client';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';

/** A journal line to append: signed amount and the balance after it. */
export interface LedgerPlannedEntry {
  kind: LoyaltyEntryKind;
  amount: Prisma.Decimal;
  balanceAfter: Prisma.Decimal;
}

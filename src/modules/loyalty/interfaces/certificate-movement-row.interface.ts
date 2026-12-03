import { Prisma } from '@prisma/client';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';

/** Signed sum of the journal lines of one kind: before the period and within it. */
export interface CertificateMovementRow {
  kind: LoyaltyEntryKind;
  before: Prisma.Decimal;
  within: Prisma.Decimal;
}

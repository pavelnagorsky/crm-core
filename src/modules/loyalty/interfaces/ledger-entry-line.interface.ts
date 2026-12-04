import { Prisma } from '@prisma/client';
import { LedgerPlannedEntry } from './ledger-planned-entry.interface.js';

/** A journal line with its own data on top of the change meta. */
export interface EntryLine extends LedgerPlannedEntry {
  clientId?: string | null;
  paymentId?: string | null;
  validUntilFrom?: Date | null;
  validUntilTo?: Date | null;
  /** VOID: money given back to the buyer. */
  refundAmount?: Prisma.Decimal | null;
}

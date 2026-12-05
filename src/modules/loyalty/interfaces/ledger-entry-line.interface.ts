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
  /** Abonement: the counter of the visits. */
  counterId?: string | null;
  /** Abonement: money of the line, signed. */
  value?: Prisma.Decimal | null;
  /** VISIT, VISIT_REVERSAL. */
  bookingItemId?: string | null;
  /** FREEZE. */
  freezeId?: string | null;
  /** WRITE_OFF by hand: the key of the request, unique per account. */
  idempotencyKey?: string | null;
}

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
  /** Bonus EARN, WELCOME, REFERRAL: the purchase it is for. */
  purchaseId?: string | null;
  /** Bonus REFERRAL: the new client whose first visit brought it. */
  referredClientId?: string | null;
  /** A take-off the balance could not cover: how much it had to take, signed. */
  requestedAmount?: Prisma.Decimal | null;
}

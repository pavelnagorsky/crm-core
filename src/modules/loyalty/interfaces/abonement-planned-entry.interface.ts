import { Prisma } from '@prisma/client';
import { LedgerPlannedEntry } from './ledger-planned-entry.interface.js';

/** An abonement journal line: `amount` is visits, `value` the money of the line, both signed. */
export interface AbonementPlannedEntry extends LedgerPlannedEntry {
  /** The counter the visits belong to; null for lines of the whole account (ISSUE, START, FREEZE, ...). */
  counterId: string | null;
  value: Prisma.Decimal;
}

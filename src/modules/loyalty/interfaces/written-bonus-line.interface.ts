import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';

/** What a requested bonus line became: `amount` was written, `requested` was asked for. */
export interface WrittenBonusLine {
  kind: LoyaltyEntryKind;
  amount: number;
  requested: number;
}

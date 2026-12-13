import { WrittenBonusLine } from './written-bonus-line.interface.js';

/** Bonus lines written for one client. No account and only take-offs: nothing written, `accountId` null. */
export interface BonusLinesResult {
  accountId: string | null;
  /** Balance after the lines. */
  balance: number;
  lines: WrittenBonusLine[];
}

import { LoyaltyLevel } from '@prisma/client';
import { BonusNextLevel } from './bonus-next-level.interface.js';

/** The bonus block of a client card (docs/loyalty-stage2-api.md, section 10). Days `YYYY-MM-DD`, money strings. */
export interface ClientBonusView {
  programEnabled: boolean;
  balance: number;
  burnOn: string | null;
  /** Null: the program was never set up. */
  level: LoyaltyLevel | null;
  levelReachedOn: string | null;
  levelReviewOn: string | null;
  keepRemaining: string | null;
  spend12m: string;
  nextLevel: BonusNextLevel | null;
}

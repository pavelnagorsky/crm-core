import { LoyaltyRewardType } from '../../loyalty-bonuses/enums/loyalty-reward-type.enum.js';

/** Bonuses and the level of a client as guests see them, while the program is on. */
export interface ClientBonuses {
  /** Whole bonuses; 0 for a client without an account. */
  balance: number;
  /** The day the balance burns without visits, `YYYY-MM-DD`; null when nothing burns. */
  burnOn: string | null;
  /** The program has more than one level: only then the level has a name worth showing. */
  hasLevels: boolean;
  /** The level of the client, the first one without an own; null in a program without levels. */
  level: {
    name: string;
    rewardType: LoyaltyRewardType;
    servicesPercent: string;
    productsPercent: string;
    reviewOn: string | null;
  } | null;
}

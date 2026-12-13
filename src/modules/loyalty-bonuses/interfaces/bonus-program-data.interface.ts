import { BonusSpendScope } from '@prisma/client';
import { BonusLevelData } from './bonus-level-data.interface.js';

/** The whole program as a save sends it (docs/loyalty-stage2-api.md, section 2). */
export interface BonusProgramData {
  enabled: boolean;
  /** `YYYY-MM-DD`. */
  countPurchasesFrom: string;
  maxPaymentPercent: number;
  bonusSpendScope: BonusSpendScope;
  earnOnPrepaidSales: boolean;
  expiryDays: number | null;
  welcomeBonus: number;
  referralBonus: number;
  referralMonthlyLimit: number | null;
  levels: BonusLevelData[];
}

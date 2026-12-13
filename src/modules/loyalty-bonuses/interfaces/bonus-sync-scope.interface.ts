import { LoyaltyPurchase } from '@prisma/client';
import { PurchaseBonusTotal } from '../../loyalty/interfaces/purchase-bonus-total.interface.js';
import { BonusProgramWithLevels } from './bonus-program-with-levels.interface.js';
import { BrandBonusLocale } from '../program/interfaces/brand-bonus-locale.interface.js';
import { PurchaseSyncContext } from './purchase-sync-context.interface.js';

/** One purchase sync in progress: the row, the program and the lines it already has. */
export interface BonusSyncScope extends PurchaseSyncContext {
  purchase: LoyaltyPurchase;
  program: BonusProgramWithLevels | null;
  locale: BrandBonusLocale;
  /** Today in the brand zone, `YYYY-MM-DD`. */
  today: string;
  /** Bonus lines of the purchase before this sync. */
  totals: PurchaseBonusTotal[];
  /** occurredAt of the lines this sync writes: the purchase time for its first lines, else now. */
  entryAt: Date;
}

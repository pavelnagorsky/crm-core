import { PromotionLimitRow } from './promotion-limit-row.interface.js';

/** How a pricing session reads the facts of its subject (PricingContextService.facts). */
export interface SubjectFactsOptions {
  /** Lock the limited promotions: only inside the transaction that writes the prices. */
  lock: boolean;
  /** The limited promotions of the session snapshot, when they are not locked. */
  snapshotLimits: () => Promise<PromotionLimitRow[]>;
  /** Uses may come from the 30-second cache (a PREVIEW session). */
  cachedUsage: boolean;
}

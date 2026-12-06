import { Prisma } from '@prisma/client';
import { PromotionLimitRow } from './promotion-limit-row.interface.js';

/** How a pricing session reads the facts of its subject (PricingContextService.facts). */
export interface SubjectFactsOptions {
  /** The transaction of the session: the reads run in it. */
  tx?: Prisma.TransactionClient;
  /** Lock the limited promotions in `tx` (a STORE session with a transaction). */
  lock: boolean;
  /** The limited promotions of the session snapshot, when they are not locked. */
  snapshotLimits: () => Promise<PromotionLimitRow[]>;
  /** Uses may come from the 30-second cache (a PREVIEW session without a transaction). */
  cachedUsage: boolean;
}

import { PriceChangeCatalog } from '@prisma/client';
import { PriceChangeApplyResult } from './price-change-apply-result.interface.js';

export interface PriceChangeWriteResult {
  changeId: string;
  catalog: PriceChangeCatalog;
  /** True when the change was applied at once (no date). */
  applied: boolean;
  /** Earlier changes whose date had come, applied in the same transaction. */
  dueApplied?: PriceChangeApplyResult[];
}

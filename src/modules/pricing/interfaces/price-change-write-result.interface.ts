import { PriceChangeCatalog } from '@prisma/client';

export interface PriceChangeWriteResult {
  changeId: string;
  catalog: PriceChangeCatalog;
  /** True when the change was applied at once (no date). */
  applied: boolean;
}

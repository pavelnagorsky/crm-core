import { createHash } from 'node:crypto';
import { ProductImportPlan } from '../interfaces/product-import-plan.interface.js';

/** What the user saw in the preview: every decision and value of the plan. */
export function productImportHash(
  locationId: string,
  canReceive: boolean,
  plan: ProductImportPlan,
): string {
  return createHash('sha256')
    .update(JSON.stringify([locationId, canReceive, plan.rows]))
    .digest('hex');
}

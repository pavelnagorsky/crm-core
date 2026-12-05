import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { InventorySaleOptions } from '../../inventory/interfaces/inventory-sale-options.interface.js';

/** Stock options of a sale: the adjustment only for a user who may correct stock. */
export function stockOptions(
  adjustMissingStock: boolean | undefined,
  canAdjustStock: boolean,
  actor: AuditActor,
): InventorySaleOptions {
  return {
    adjustMissingStock: adjustMissingStock && canAdjustStock ? { actor } : null,
  };
}

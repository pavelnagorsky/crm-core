import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

export interface InventorySaleOptions {
  /**
   * Receive the missing quantity as a stock adjustment ("found on sale") in the same
   * transaction. Only for users allowed to adjust stock; without it a shortfall is 409
   * INVENTORY_INSUFFICIENT_STOCK { lines }.
   */
  adjustMissingStock?: { actor: AuditActor } | null;
}

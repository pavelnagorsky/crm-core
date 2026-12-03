import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Void every active record of one operation. The caller holds the order lock. */
export interface VoidPaymentCommand {
  locationId: string;
  orderId: string;
  /** The visit of a visit order, null for a sale. */
  bookingId: string | null;
  operationId: string;
  reason: string | null;
  actor: AuditActor;
}

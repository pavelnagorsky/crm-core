import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Where and by whom a journal change happened; shared by every line of the change. */
export interface LoyaltyEntryMeta {
  /** When it happened for reports: the payment, sale or refund date. */
  occurredAt: Date;
  actor: AuditActor;
  locationId?: string | null;
  orderId?: string | null;
  bookingId?: string | null;
  paymentId?: string | null;
  reason?: string | null;
}

import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/**
 * Give money back. The caller holds the order lock. The method is not asked: the ledger splits
 * the amount by how the order was paid (`refundSplit`).
 */
export interface RefundCommand {
  locationId: string;
  orderId: string;
  /** The visit of a visit order, null for a sale. */
  bookingId: string | null;
  currency: string;
  amount: Prisma.Decimal;
  occurredAt: Date;
  reason: string | null;
  idempotencyKey: string;
  requestHash: string;
  /** The product return the refund is part of. */
  orderReturnId: string | null;
  actor: AuditActor;
}

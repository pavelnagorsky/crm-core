import { Prisma } from '@prisma/client';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';

/** Money returned for a sold certificate or abonement: the seller loses the same share of the commission. */
export interface LoyaltyRefundCommissionInput {
  orderItemId: string;
  refundAmount: Prisma.Decimal;
  occurredAt: Date;
  reason: string;
  actor: AuditActor;
}

import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/**
 * Manual void of a certificate (its whole balance) or «Вернуть» of an abonement (its visits and the
 * money left): VOID lines, the last one with the refund.
 */
export interface VoidLoyaltyAccountInput {
  accountId: string;
  reason: string;
  /** The refund date with a refund, else now; the line is never dated before the previous one. */
  occurredAt: Date;
  /** Money given back to the buyer, written on the VOID line; null without a refund. */
  refundAmount: Prisma.Decimal | null;
  /** Where the administrator works; null when not tied to a location. */
  locationId: string | null;
  actor: AuditActor;
}

import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** A REFUND Payment record with method CERTIFICATE: money of an order back to the certificate. */
export interface RefundToCertificateInput {
  accountId: string;
  /** Positive. */
  amount: Prisma.Decimal;
  /** The REFUND Payment record. */
  paymentId: string;
  orderId: string;
  bookingId: string | null;
  locationId: string;
  /** occurredAt of the refund. */
  occurredAt: Date;
  reason: string | null;
  actor: AuditActor;
}

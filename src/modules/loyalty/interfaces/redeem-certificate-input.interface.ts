import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** One CERTIFICATE payment record: the REDEEM line of its account. */
export interface RedeemCertificateInput {
  accountId: string;
  /** Positive. */
  amount: Prisma.Decimal;
  /** The CERTIFICATE Payment record. */
  paymentId: string;
  orderId: string;
  bookingId: string | null;
  locationId: string;
  /** occurredAt of the payment. */
  occurredAt: Date;
  /**
   * Client of the order (visit or sale), null without one. A certificate without a client gets
   * linked to it (CLIENT_LINKED in the same transaction); the line keeps it as the payer.
   */
  clientId: string | null;
  actor: AuditActor;
}

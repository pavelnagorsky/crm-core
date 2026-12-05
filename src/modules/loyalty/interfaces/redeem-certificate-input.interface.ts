import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** One CERTIFICATE payment record: the REDEEM line of its account. */
export interface RedeemCertificateInput {
  accountId: string;
  /** Positive. */
  amount: Prisma.Decimal;
  /** The CERTIFICATE Payment record. */
  paymentId: string;
  /** The payment operation of the record: `loyalty.certificate-redeemed` carries it. */
  paymentOperationId: string;
  /**
   * What this certificate paid in the payment this one replaces; null when it replaces none or
   * did not use the certificate. The same amount does not tell the client again.
   */
  replacedAmount: Prisma.Decimal | null;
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

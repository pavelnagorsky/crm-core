import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { CertificateEligibleBase } from './certificate-eligible-base.interface.js';
import { PaymentRequest } from './payment-request.interface.js';

/**
 * Record or replace the payment of an order. The caller holds the order lock. The expectations
 * of the request are checked against the locked journal.
 */
export interface PaymentCommand {
  locationId: string;
  orderId: string;
  /** The visit of a visit order, null for a sale: the journal lines of certificates name it. */
  bookingId: string | null;
  /** Client of the visit or sale: a certificate without a client gets linked to it. */
  clientId: string | null;
  currency: string;
  /** Computed by the caller under the order lock. */
  amountDue: Prisma.Decimal;
  /** What certificates may pay, computed by the caller under the order lock. */
  eligibleBase: CertificateEligibleBase;
  request: PaymentRequest;
  /** Date of a new payment without an explicit date. A replacement keeps the replaced date. */
  defaultOccurredAt: Date;
  idempotencyKey: string;
  requestHash: string;
  actor: AuditActor;
  /** Whether an active payment may be replaced (order:write). */
  canReplace: boolean;
}

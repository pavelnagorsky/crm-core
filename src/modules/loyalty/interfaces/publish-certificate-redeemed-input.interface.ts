import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** What payments tell loyalty, in the payment transaction, for a certificate the payment spent. */
export interface PublishCertificateRedeemedInput {
  accountId: string;
  /** What this payment took from the certificate. */
  amount: Prisma.Decimal | string;
  /** The location of the payment: the notice goes from it. */
  locationId: string;
  paymentOperationId: string;
  actor: AuditActor;
}

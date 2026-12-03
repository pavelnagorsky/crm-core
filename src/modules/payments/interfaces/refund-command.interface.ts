import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';

/** Give money back. The caller holds the order lock. */
export interface RefundCommand {
  locationId: string;
  orderId: string;
  /** The visit of a visit order, null for a sale. */
  bookingId: string | null;
  currency: string;
  method: PaymentMethod;
  /** The certificate the money goes back to; required with CERTIFICATE, null otherwise. */
  accountId: string | null;
  amount: Prisma.Decimal;
  occurredAt: Date;
  reason: string | null;
  idempotencyKey: string;
  requestHash: string;
  /** The product return the refund is part of. */
  orderReturnId: string | null;
  actor: AuditActor;
}

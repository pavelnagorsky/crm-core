import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';

/** A manual void of a certificate or «Вернуть» of an abonement, maybe with money back. */
export interface VoidAccountCommand {
  brandId: string;
  /** The account as read before the lock: where and by which order it was sold. */
  account: { id: string; soldLocationId: string; orderId: string; currency: string };
  reason: string;
  /** Money given back as asked; null or 0 without a refund. */
  amount: Prisma.Decimal | null;
  /**
   * The payment mark of the refund where the sale location tracks payments: the refund also goes
   * to the payment journal of the sale order. Null otherwise.
   */
  method: PaymentMethod | null;
  /** The refund date, or now without a refund. */
  refundAt: Date;
  idempotencyKey: string;
  requestHash: string;
  actor: AuditActor;
}

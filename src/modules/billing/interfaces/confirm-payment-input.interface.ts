import { Prisma, SubscriptionPaymentMethod } from '@prisma/client';
import { BillingActor } from './billing-actor.interface.js';

/** «Оплачено» of an administrator. */
export interface ConfirmPaymentInput {
  paidAt: Date;
  method: SubscriptionPaymentMethod;
  /** Must equal the payment snapshot, otherwise PAYMENT_MISMATCH and nothing is applied. */
  amount: Prisma.Decimal | string;
  currency: string;
  reference?: string | null;
  adminNote?: string | null;
  actor: BillingActor;
}

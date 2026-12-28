import {
  BillingPeriod,
  BillingPlan,
  Prisma,
  SubscriptionPaymentMethod,
} from '@prisma/client';
import { BillingActor } from './billing-actor.interface.js';

/** Payment recorded by an admin without a request: created PAID and applied at once. */
export interface AdminPaymentInput {
  plan: BillingPlan;
  billingPeriod: BillingPeriod;
  /** Id of the payment to be: a repeated request finds it and adds nothing. */
  operationId: string;
  amount: Prisma.Decimal;
  currency: string;
  paidAt: Date;
  method: SubscriptionPaymentMethod;
  reference: string | null;
  adminNote: string | null;
  /** Closes the open request for the same; without it such a request stops the payment. */
  replacePending: boolean;
  actor: BillingActor;
}

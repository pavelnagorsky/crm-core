import { OnlinePaymentProvider } from '../payments/online/interfaces/online-payment-provider.interface.js';
import { BillingPeriod, BillingPlan } from '@prisma/client';
import { RenewalAgreement } from '../payments/renewals/interfaces/renewal-agreement.interface.js';
import { BillingActor } from './billing-actor.interface.js';
import { SubscriptionPrice } from './subscription-price.interface.js';

/** Owner request for renewal: plan and price are already checked by the caller. */
export interface PaymentRequestInput {
  plan: BillingPlan;
  billingPeriod: BillingPeriod;
  price: SubscriptionPrice;
  comment: string | null;
  actor: BillingActor;
  /** Who takes the money online; null: a manager sends the payment details. */
  provider: OnlinePaymentProvider | null;
  /** The link it is paid by. */
  linkId?: string;
  /** «Оплатить с автопродлением». */
  renewal?: RenewalAgreement;
}

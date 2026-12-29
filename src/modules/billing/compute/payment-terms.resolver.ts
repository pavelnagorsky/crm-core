import { SubscriptionPayment } from '@prisma/client';
import { AiPaymentTerms } from '../interfaces/ai-payment-terms.interface.js';
import { PaymentTerms } from '../interfaces/payment-terms.interface.js';

/** What a stored payment buys. The database keeps the columns of its purpose filled (SubscriptionPayment_purpose_ck). */
export class PaymentTermsResolver {
  private constructor() {}

  static ofPlan(
    { planId, billingPeriod }: SubscriptionPayment,
    paidAt: Date,
  ): PaymentTerms {
    if (!planId || !billingPeriod)
      throw new Error('A payment for the plan has no plan');
    return { planId, billingPeriod, paidAt };
  }

  static ofAi(
    {
      addonKind,
      addonDialogs,
      addonPeriodIds,
      billingPeriod,
    }: SubscriptionPayment,
    paidAt: Date,
  ): AiPaymentTerms {
    if (!addonKind || !addonDialogs)
      throw new Error('A payment for the AI has no pack');
    return {
      kind: addonKind,
      dialogs: addonDialogs,
      billingPeriod,
      monthIds: addonPeriodIds,
      paidAt,
    };
  }
}

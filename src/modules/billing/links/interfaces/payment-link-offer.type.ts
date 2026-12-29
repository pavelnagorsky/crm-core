import {
  BillingPeriod,
  BillingPlan,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { AiPackQuote } from '../../interfaces/ai-pack-quote.interface.js';
import { SubscriptionPrice } from '../../interfaces/subscription-price.interface.js';

/** What a link sells today. */
export type PaymentLinkOffer = { price: SubscriptionPrice } & (
  | {
      purpose: typeof SubscriptionPaymentPurpose.PLAN;
      plan: BillingPlan;
      billingPeriod: BillingPeriod;
    }
  | {
      purpose: typeof SubscriptionPaymentPurpose.AI_CLIENT_BOOKING;
      quote: AiPackQuote;
    }
  | { purpose: typeof SubscriptionPaymentPurpose.OTHER; title: string }
);

import { AiAddonPaymentKind, BillingPeriod } from '@prisma/client';
import { SubscriptionPrice } from './subscription-price.interface.js';

/** What a payment for the AI made today buys. */
export interface AiPackQuote {
  /** UPGRADE: a bigger pack for the months already paid, their dates stay. */
  kind: AiAddonPaymentKind;
  dialogs: number;
  /** Null for UPGRADE: every month is paid as it was bought. */
  billingPeriod: BillingPeriod | null;
  price: SubscriptionPrice;
  periodStart: Date;
  periodEnd: Date;
  /** UPGRADE: the months that get the bigger pack. */
  monthIds: string[];
  /** UPGRADE: the end of the first of them, the amount is right until then. */
  validUntil: Date | null;
  /** The access of the plan ends before this term: when it does. The AI does not work in a closed business. */
  planEndsAt: Date | null;
}

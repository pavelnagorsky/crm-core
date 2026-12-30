import {
  BillingPeriod,
  Prisma,
  RenewalProblem,
  SubscriptionPaymentPurpose,
} from '@prisma/client';

/** Auto-renewal of the plan or of the AI as people see it. */
export interface AutoRenewalView {
  purpose: SubscriptionPaymentPurpose;
  enabled: boolean;
  /** Null: the card is being charged, or it will not be. */
  nextChargeAt: Date | null;
  amount: Prisma.Decimal;
  currency: string;
  /** For which term the amount is. */
  billingPeriod: BillingPeriod;
  /** Why the card will not be charged, or why it cannot be switched on. */
  problem: RenewalProblem | null;
}

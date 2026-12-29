import { BillingPeriod, BillingPlan } from '@prisma/client';
import { SubscriptionState } from '../enums/subscription-state.enum.js';
import { BillingUsage } from './billing-usage.interface.js';
import { EffectiveLimits } from './effective-limits.interface.js';
import { OpenPayment } from './open-payment.interface.js';
import { SubscriptionEndFacts } from './subscription-end-facts.interface.js';

/** What the platform admin knows about the money of a business. */
export interface BrandSubscriptionState extends SubscriptionEndFacts {
  brandId: string;
  subscriptionId: string;
  state: SubscriptionState;
  /** Closed by a stopped payment or by support while blocking is on. */
  isBlocked: boolean;
  plan: Pick<BillingPlan, 'id' | 'code' | 'name' | 'pricingMode'> | null;
  billingPeriod: BillingPeriod | null;
  countryCode: string;
  trialEndsAt: Date;
  /** Local "YYYY-MM-DD" of the last day with access, inclusive. */
  lastAccessDate: string;
  graceEndsAt: Date;
  /** Calendar days until access ends (TRIAL, ACTIVE) or until grace ends (PAST_DUE). */
  daysLeft: number | null;
  /** The saved card will be charged for the plan by itself. */
  isRenewalExpected: boolean;
  /** «Платит»: the plan is paid with money ahead of now, during the trial too. */
  isPaying: boolean;
  /** «На подаренных днях»: has a paid period, but not one paid with money. */
  isOnGiftedDays: boolean;
  suspendedAt: Date | null;
  suspendReason: string | null;
  /** The open request for «Сеть». */
  customPlanRequestedAt: Date | null;
  customPlanRequestComment: string | null;
  /** Open requests for the plan and for the AI, the oldest first. */
  pendingPayments: OpenPayment[];
  limits: EffectiveLimits;
  usage: BillingUsage;
  overLimit: boolean;
  /** No plan on sale fits and no custom one is assigned. */
  needsCustomPlan: boolean;
  createdAt: Date;
}

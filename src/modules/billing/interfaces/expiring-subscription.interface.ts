import { BillingPeriod, BillingPlan } from '@prisma/client';
import { SubscriptionState } from '../enums/subscription-state.enum.js';
import { Money } from './money.interface.js';

/** A business whose access ends soon. */
export interface ExpiringSubscription {
  brandId: string;
  state: SubscriptionState;
  plan: Pick<BillingPlan, 'id' | 'code' | 'name'> | null;
  billingPeriod: BillingPeriod | null;
  accessEndsAt: Date;
  lastAccessDate: string;
  daysLeft: number | null;
  isPaying: boolean;
  /** Paid for the plan at least once, maybe long ago. */
  hasPaid: boolean;
  /** The card will be charged by itself. */
  isRenewalExpected: boolean;
  /** «Ожидаем»: the price of the plan for its period, of a paying business only; null: nothing to expect. */
  expected: Money | null;
}

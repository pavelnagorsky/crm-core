import { BillingPlan, BillingPlanPrice } from '@prisma/client';

/** A plan in the admin list: prices in force and scheduled ones, all countries. */
export interface AdminBillingPlan {
  plan: BillingPlan;
  subscriptions: number;
  /** Businesses on it that pay with money now. */
  payingCount: number;
  currentPrices: BillingPlanPrice[];
  upcomingPrices: BillingPlanPrice[];
}

import { SubscriptionState } from '../enums/subscription-state.enum.js';

/** What support sees about the subscription of a business at a glance. */
export interface BrandPlanSummary {
  /** Null: no plan chosen yet. */
  planName: string | null;
  state: SubscriptionState;
  /** Local "YYYY-MM-DD" of the last day with access, inclusive. */
  lastAccessDate: string | null;
}

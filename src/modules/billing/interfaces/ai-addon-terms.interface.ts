import { AiAddon, BillingSettings } from '@prisma/client';
import { AiAddonMonth } from './ai-addon-month.interface.js';
import { SubscriptionWithPlan } from './subscription-with-plan.interface.js';

/** Everything billing knows about a paid feature of the AI in a business. What is spent it does not know. */
export interface AiAddonTerms {
  subscription: SubscriptionWithPlan;
  settings: BillingSettings;
  /** The business is closed: its plan is not paid or support stopped it. */
  isClosed: boolean;
  /** Null: nothing was started, paid or set yet. */
  addon: AiAddon | null;
  /** Paid months, past ones too, by their start. They never overlap. */
  months: AiAddonMonth[];
}

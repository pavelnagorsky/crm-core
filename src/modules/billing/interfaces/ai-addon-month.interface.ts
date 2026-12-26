import { AiAddonPeriod, BillingPeriod } from '@prisma/client';

/** A paid month with how it was paid; `payment: null`: given by an administrator. */
export interface AiAddonMonth extends AiAddonPeriod {
  payment: { billingPeriod: BillingPeriod | null } | null;
}

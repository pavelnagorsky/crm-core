import { BillingPeriod } from '@prisma/client';
import { Money } from './money.interface.js';

/** What a business pays regularly, today. */
export interface BusinessIncome {
  brandId: string;
  billingPeriod: BillingPeriod;
  /** A month; a year is a twelfth. Null: the subscription has no price. */
  monthly: Money | null;
}

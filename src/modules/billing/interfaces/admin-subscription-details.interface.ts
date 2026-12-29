import { SubscriptionEvent } from '@prisma/client';
import { AdminSubscriptionItem } from './admin-subscription-item.interface.js';
import { PaymentWithMoney } from './payment-with-money.interface.js';

export interface AdminSubscriptionDetails extends AdminSubscriptionItem {
  pricingCountry: string;
  currency: string;
  /** Latest payments, newest first. */
  payments: PaymentWithMoney[];
  /** Latest events, newest first. */
  events: SubscriptionEvent[];
}

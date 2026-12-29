import { SavedCard, SubscriptionEvent } from '@prisma/client';
import { AutoRenewalView } from '../renewals/interfaces/auto-renewal-view.interface.js';
import { AdminSubscriptionItem } from './admin-subscription-item.interface.js';
import { PaymentWithMoney } from './payment-with-money.interface.js';

export interface AdminSubscriptionDetails extends AdminSubscriptionItem {
  pricingCountry: string;
  currency: string;
  /** What renews itself. */
  renewals: AutoRenewalView[];
  card: SavedCard | null;
  /** Latest payments, newest first. */
  payments: PaymentWithMoney[];
  /** Latest events, newest first. */
  events: SubscriptionEvent[];
}

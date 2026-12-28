import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { SubscriptionPaymentOrderBy } from '../enums/subscription-payment-order-by.enum.js';

export interface PaymentSort {
  orderBy?: SubscriptionPaymentOrderBy;
  orderDirection?: OrderDirection;
}

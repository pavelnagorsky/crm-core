import { OnlinePaymentProvider } from '../payments/online/interfaces/online-payment-provider.interface.js';
import { BillingActor } from './billing-actor.interface.js';
import { SubscriptionPrice } from './subscription-price.interface.js';

/** A service of ours is paid by a link only. */
export interface ServicePaymentInput {
  title: string;
  price: SubscriptionPrice;
  actor: BillingActor;
  provider: OnlinePaymentProvider;
  linkId: string;
}

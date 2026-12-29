import { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';
import { OnlineSale } from '../interfaces/online-sale.interface.js';
import { OpenedPage } from '../interfaces/opened-page.interface.js';
import { ProviderRequest } from '../interfaces/provider-request.interface.js';

/** What the shared tests need to play the other side of a provider. */
export interface ProviderStand {
  provider: OnlinePaymentProvider;
  /** A sale this provider takes. */
  sale: OnlineSale;
  /** Somebody enters a card on the page. */
  pay(page: OpenedPage, card: 'good' | 'empty'): void;
  /** Nobody paid in time. */
  expire(page: OpenedPage): void;
  /** Every request fails before it reaches the provider. */
  goSilent(): void;
  /** The next request does its work, but its answer is lost on the way. */
  loseNextAnswer(): void;
  /** Unfinished refunds reach their end. */
  settle(): void;
  /** How many times money really moved, by kind. */
  moved(kind: 'payment' | 'refund'): number;
  /** The notification about a paid page. */
  webhook(page: OpenedPage): ProviderRequest;
  /** The payer disputes the payment in their bank; the notification about it. */
  dispute(page: OpenedPage): ProviderRequest;
}

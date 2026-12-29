import { OnlineRefunds } from './online-refunds.interface.js';
import { OnlineSale } from './online-sale.interface.js';
import { OnlineTransaction } from './online-transaction.interface.js';
import { OpenPageCommand } from './open-page-command.interface.js';
import { OpenedPage } from './opened-page.interface.js';
import { OperationRef } from './operation-ref.interface.js';
import { PageRef } from './page-ref.interface.js';
import { PaymentPageSnapshot } from './payment-page-snapshot.interface.js';
import { PreAuthorizeCheck } from './pre-authorize-check.interface.js';
import { ProviderRequest } from './provider-request.interface.js';
import { SavedCards } from './saved-cards.interface.js';
import { WebhookReading } from './webhook-reading.type.js';

/**
 * A company that takes online payments. All that is particular to it lives in its folder under `payments/providers`:
 * nothing outside knows its name, statuses, codes or units. It moves money and reports facts; it never reads or writes
 * our database. An ability it does not have is an absent part. Each one passes `describeOnlineProvider`.
 */
export interface OnlinePaymentProvider {
  /** Stored with every payment: old ones are served by the provider that took them. */
  readonly code: string;
  /** The shop at the provider, stored as well. */
  readonly account: string;
  /** Payments without real money. */
  readonly isTest: boolean;
  /** Takes new sales. One that does not still serves its old money and charges the cards it keeps. */
  readonly sells: boolean;

  readonly refunds?: OnlineRefunds;
  readonly savedCards?: SavedCards;
  readonly preAuthorize?: PreAuthorizeCheck;

  /** The country and the currency are its own. */
  supports(sale: OnlineSale): boolean;

  /** Throws when the page did not open. Nobody has seen its address then, so nobody can pay on it. */
  openPage(command: OpenPageCommand): Promise<OpenedPage>;

  /** Never throws: no answer is the state UNKNOWN. */
  fetchPage(page: PageRef): Promise<PaymentPageSnapshot>;

  /**
   * The money moved under our id: a payment on a page, a charge or a refund. Null: none so far; a search may lag, so a
   * repeat keeps the id. Throws when the answer is missing or unreadable.
   */
  findOperation(operation: OperationRef): Promise<OnlineTransaction | null>;

  /** A transaction by its own id. Null and throws as above. */
  findTransaction(uid: string): Promise<OnlineTransaction | null>;

  readWebhook(request: ProviderRequest): WebhookReading;
}

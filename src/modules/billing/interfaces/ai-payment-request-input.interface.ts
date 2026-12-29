import { OnlinePaymentProvider } from '../payments/online/interfaces/online-payment-provider.interface.js';
import { AiPackQuote } from './ai-pack-quote.interface.js';
import { RenewalAgreement } from '../payments/renewals/interfaces/renewal-agreement.interface.js';
import { BillingActor } from './billing-actor.interface.js';

/** Owner request for the AI: the quote is computed under the lock by the caller. */
export interface AiPaymentRequestInput {
  quote: AiPackQuote;
  actor: BillingActor;
  /** Who takes the money online; null: a manager sends the payment details. */
  provider: OnlinePaymentProvider | null;
  /** The link it is paid by. */
  linkId?: string;
  /** «Оплатить с автопродлением». */
  renewal?: RenewalAgreement;
}

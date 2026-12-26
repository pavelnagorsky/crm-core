import { AiPackQuote } from './ai-pack-quote.interface.js';
import { BillingActor } from './billing-actor.interface.js';

/** Owner request for the AI: the quote is computed under the lock by the caller. */
export interface AiPaymentRequestInput {
  quote: AiPackQuote;
  actor: BillingActor;
}

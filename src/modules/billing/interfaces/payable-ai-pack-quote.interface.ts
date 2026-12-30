import { RenewalQuote } from '../renewals/interfaces/renewal-quote.interface.js';
import { AiPackQuote } from './ai-pack-quote.interface.js';

/** The quote an owner sees before paying. */
export interface PayableAiPackQuote extends AiPackQuote {
  canPayOnline: boolean;
  /** Null: only without auto-renewal. */
  renewal: RenewalQuote | null;
  /** Paid without auto-renewal, this switches off the one that is on. */
  stopsRenewal: boolean;
}

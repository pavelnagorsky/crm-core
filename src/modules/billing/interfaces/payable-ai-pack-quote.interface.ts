import { AiPackQuote } from './ai-pack-quote.interface.js';

/** The quote an owner sees before paying. */
export interface PayableAiPackQuote extends AiPackQuote {
  canPayOnline: boolean;
}

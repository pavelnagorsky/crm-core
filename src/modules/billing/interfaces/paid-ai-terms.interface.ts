import { AiPackTerms } from './ai-pack-terms.interface.js';
import { PaidAiMonth } from './paid-ai-month.interface.js';

/** What the regular income from the AI of a business is counted by. */
export interface PaidAiTerms extends AiPackTerms {
  /** The month that goes on now, or the first one paid ahead. */
  month: PaidAiMonth;
}

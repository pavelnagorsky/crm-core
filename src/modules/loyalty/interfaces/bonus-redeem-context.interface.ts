import { BonusEligibleBase } from './bonus-eligible-base.interface.js';
import { BonusPaymentTerms } from './bonus-payment-terms.interface.js';

/** What the checks of a bonus payment need beyond the account (docs/loyalty-stage2-api.md, section 6). */
export interface BonusRedeemContext {
  /** The program of the brand; null - never set up (as off). */
  terms: BonusPaymentTerms | null;
  /** Client of the order; null without one. */
  clientId: string | null;
  base: BonusEligibleBase;
}

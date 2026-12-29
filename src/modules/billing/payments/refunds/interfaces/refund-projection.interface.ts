import { RefundCalculation } from './refund-calculation.interface.js';
import { RefundOutcome } from './refund-outcome.interface.js';

export interface RefundProjection {
  calculation: RefundCalculation;
  /** One for each access an administrator may choose here; the first is the usual one. */
  outcomes: RefundOutcome[];
}

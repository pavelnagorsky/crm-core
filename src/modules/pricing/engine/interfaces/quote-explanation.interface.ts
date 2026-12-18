import { PricedSegment } from './priced-segment.interface.js';
import { PriceRuleNotApplied } from './price-rule-not-applied.interface.js';
import { VisitQuote } from './visit-quote.interface.js';

/** A quote and the surcharge rules that did not apply to it (in display order). */
export interface QuoteExplanation {
  quote: VisitQuote;
  notApplied: PriceRuleNotApplied[];
  /** By line: the segments of an hourly line, null for a FIXED one. */
  segments: (PricedSegment[] | null)[];
}

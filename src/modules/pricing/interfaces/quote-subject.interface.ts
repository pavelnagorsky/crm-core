import { SaleQuoteSubject } from './sale-quote-subject.interface.js';
import { VisitQuoteSubject } from './visit-quote-subject.interface.js';

/** Who and what a pricing session prices (docs/refactoring-plan.md, D5). */
export type QuoteSubject = VisitQuoteSubject | SaleQuoteSubject;

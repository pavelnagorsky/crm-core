import { QuoteSubjectKind } from '../enums/quote-subject-kind.enum.js';

/**
 * A separate sale (Order.bookingId = null): sold at the desk (ADMIN), without a visit, so lead
 * time conditions give NO_VISIT. The client is new only without live bookings and without other
 * confirmed sales of the brand; limit periods count around `at`.
 */
export interface SaleQuoteSubject {
  kind: QuoteSubjectKind.SALE;
  /** The order being priced: its uses are not counted. */
  orderId: string | null;
  clientId: string | null;
  promoCode: string | null;
  /** The sale moment. */
  at: Date;
}

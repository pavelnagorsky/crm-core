import { PriceBook } from '../../pricing/engine/price-book.js';
import { QuoteContext } from '../../pricing/engine/interfaces/quote-context.interface.js';
import { BookingPriceWindow } from './booking-price-window.interface.js';

/** How the staff options of a selection are priced: one book, one window, one context. */
export interface BookingSelectionQuote {
  book: PriceBook;
  bundleId: string | null;
  serviceIds: string[];
  window: BookingPriceWindow;
  context: QuoteContext | null;
}

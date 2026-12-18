import { PriceBook } from '../../pricing/engine/price-book.js';
import { QuoteContext } from '../../pricing/engine/interfaces/quote-context.interface.js';
import { PartyLine } from '../../calendar/interfaces/party-line.interface.js';
import { BookingPriceWindow } from './booking-price-window.interface.js';

/** How the staff options of a selection are priced: one book, one window, one context. */
export interface BookingSelectionQuote {
  book: PriceBook;
  bundleId: string | null;
  /** Every line of the selection: a company has a line per person and service. */
  lines: PartyLine[];
  window: BookingPriceWindow;
  context: QuoteContext | null;
  /** Length per line the guest picked for an hourly service; null: its default length. */
  minutes: (number | null)[];
}

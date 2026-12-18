import { PriceAdjustment } from './price-adjustment.interface.js';
import { RangeLinePrice } from './range-line-price.interface.js';
import { QuoteLineRequest } from './quote-line-request.interface.js';

/** A line priced up to its list price, before discounts. Minor units. */
export interface ListedLine {
  line: QuoteLineRequest;
  basePrice: number;
  staffPrice: number;
  listPrice: number;
  /** Staff, surcharge and rounding layers. */
  adjustments: PriceAdjustment[];
  /** An hourly line priced by segments; null for a FIXED line or the price of an hour. */
  range: RangeLinePrice | null;
  /** Service time of the line for minDurationMinutes; null - not known (the price of an hour). */
  serviceMinutes: number | null;
}

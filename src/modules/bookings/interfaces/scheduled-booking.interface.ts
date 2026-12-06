import { PromoCodeResult } from '../../pricing/engine/interfaces/promo-code-result.interface.js';
import { QuoteContext } from '../../pricing/engine/interfaces/quote-context.interface.js';
import { ServiceLinePrice } from '../../pricing/interfaces/service-line-price.interface.js';
import { ResolvedBookingItem } from './resolved-booking-item.interface.js';

/** Items with the staff assigned and priced, and what the promo code did. */
export interface ScheduledBooking {
  items: ResolvedBookingItem[];
  /** The quote of each item, in item order (discount options for the booking dialog). */
  prices: ServiceLinePrice[];
  promoCode: PromoCodeResult | null;
  /**
   * Per item: the qualified staff the "any staff" rule picked from, or null when the request
   * named the staff member. The booking transaction locks their days and picks again when the
   * chosen one was taken meanwhile.
   */
  anyStaff: (string[] | null)[];
  /**
   * The same team and times priced again with another context, from the same snapshot: the
   * booking transaction prices with the abonements read under their lock.
   */
  reprice: (context: QuoteContext | null) => ScheduledBooking;
}

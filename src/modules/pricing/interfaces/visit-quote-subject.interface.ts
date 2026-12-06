import { QuoteSubjectKind } from '../enums/quote-subject-kind.enum.js';
import { PromotionChannel } from '../engine/enums/promotion-channel.enum.js';
import { AbonementLineChoice } from '../engine/interfaces/abonement-line-choice.interface.js';
import { LineDiscountChoice } from '../engine/interfaces/line-discount-choice.interface.js';

/**
 * A visit priced with promotions and client discounts (docs/pricing-stage4-api.md,
 * docs/pricing-stage7-api.md): its service lines and the product lines of its order.
 */
export interface VisitQuoteSubject {
  kind: QuoteSubjectKind.VISIT;
  channel: PromotionChannel;
  /** Earliest item start, UTC; null when the time is not chosen yet. */
  visitStartAt: Date | null;
  /**
   * The booking being edited, or whose order is priced: its uses are not counted, only earlier
   * bookings make the client returning, and its products count the booking period from the day
   * it was made. 404 when it is not a live booking of the location.
   */
  bookingId?: string | null;
  /** A brand client picked by id (cabinet), else looked up by phone; neither - unknown. */
  clientId?: string | null;
  phone?: string | null;
  promoCode?: string | null;
  /** Discount picks of the service lines, by line index; only from the cabinet. */
  choice?: Record<number, LineDiscountChoice>;
  /**
   * Read the ACTIVE abonements of the client with their free visits (docs/loyalty-stage3-api.md,
   * section 5): cabinet bookings, online only with a phone token of the same number.
   */
  abonements?: boolean;
  /** Abonement picks of the service lines, by line index; missing = AUTO. */
  abonementChoice?: Record<number, AbonementLineChoice>;
  /**
   * The booking period of service lines counts from this day (a client moving a booking keeps
   * the day it was made); defaults to now.
   */
  bookedAt?: Date;
  /** The moment of pricing (the price check asks "booked at"); defaults to the current time. */
  now?: Date;
}

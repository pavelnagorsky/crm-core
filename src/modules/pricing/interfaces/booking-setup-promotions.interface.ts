import { PublicPromotionView } from './public-promotion-view.interface.js';

/** Promotions part of the booking setup. */
export interface BookingSetupPromotions {
  /** Shown promotions without a code. */
  promotions: PublicPromotionView[];
  /** A promo code works online now or within the booking window, so the form asks for one. */
  hasPromoCodes: boolean;
}

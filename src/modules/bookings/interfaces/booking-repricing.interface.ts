import { Prisma } from '@prisma/client';
import { PricingSession } from '../../pricing/session/pricing-session.js';
import { BookingItemPriceWrite } from './booking-item-price-write.interface.js';

/** New price layers of the items an edit re-prices, and the promo code to store. */
export interface BookingRepricing {
  itemUpdates: { where: { id: string }; data: BookingItemPriceWrite }[];
  /** Ids of the re-priced items: their customPrice is written with the layers. */
  itemIds: string[];
  /** Upper case when its promotion applies, else null. */
  promoCode: string | null;
  /** Promotions the re-priced items use, for the limit check under the lock. */
  ruleIds: string[];
  /** The client the booking is priced for (the one an edit links). */
  clientId: string | null;
  /** Earliest item start. */
  visitStartAt: Date;
  /** The prices of the edit: its limit check runs under the lock (PricingSession.holdLimits). */
  pricing: PricingSession;
  /**
   * The abonements the items go by after the edit, in item order, for the re-check of their
   * free visits under the account locks; null when abonements were not looked at.
   */
  abonementHold: {
    brandId: string;
    items: {
      abonementAccountId: string | null;
      abonementCounterId: string | null;
    }[];
  } | null;
}

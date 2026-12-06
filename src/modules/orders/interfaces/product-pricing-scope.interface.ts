import { Prisma } from '@prisma/client';
import { PromotionChannel } from '../../pricing/engine/enums/promotion-channel.enum.js';

/**
 * The booking of a visit order. Its product lines count the booking period from the day the
 * booking was made (PricingSession).
 */
export interface ProductPricingVisit {
  bookingId: string;
  /** Visit start; null when the time is not chosen (no lead time, price of today). */
  startAt: Date | null;
  channel: PromotionChannel;
  clientId: string | null;
  promoCode: string | null;
  /** Σ listPrice of the services of the visit. */
  servicesListTotal: Prisma.Decimal;
}

/** A standalone sale. */
export interface ProductPricingSale {
  /** Sale moment: occurredAt of an immediate sale, otherwise now. */
  at: Date;
  clientId: string | null;
  promoCode: string | null;
}

/**
 * Context of the product lines of one order (docs/pricing-stage7-api.md, «Контекст строки»).
 * Exactly one of visit and sale is set.
 */
export interface ProductPricingScope {
  locationId: string;
  /** The order priced: its own promotion use is not counted. */
  orderId: string | null;
  visit: ProductPricingVisit | null;
  sale: ProductPricingSale | null;
  /** Σ listLineTotal of confirmed product lines of the order. */
  confirmedListTotal: Prisma.Decimal;
}

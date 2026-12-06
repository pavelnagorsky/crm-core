import { Prisma } from '@prisma/client';
import { LineDiscountChoice } from '../engine/interfaces/line-discount-choice.interface.js';
import { ProductPriceLineRequest } from './product-price-line-request.interface.js';

/**
 * Product lines of the session subject (PricingSession.quoteProducts). They are priced at the
 * visit start (now while the time is not chosen) or at the sale moment.
 */
export interface SessionProductsRequest {
  lines: ProductPriceLineRequest[];
  /** Discount picks by line index; missing = AUTO. */
  choice: Record<number, LineDiscountChoice>;
  /** List total of the other lines of the visit or sale: booking services, confirmed products. */
  otherListTotal: Prisma.Decimal;
}

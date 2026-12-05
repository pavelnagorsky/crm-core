import { Prisma } from '@prisma/client';
import { PromoCodeResult } from '../../pricing/engine/interfaces/promo-code-result.interface.js';
import { OrderPricingContext } from '../enums/order-pricing-context.enum.js';
import { AbonementPricingLine } from './abonement-pricing-line.interface.js';
import { CertificatePricingLine } from './certificate-pricing-line.interface.js';
import { ProductPricingLineView } from './product-pricing-line-view.interface.js';

/** POST orders/pricing: the draft lines priced, nothing stored. */
export interface OrderPricingPreview {
  currency: string;
  context: OrderPricingContext;
  lines: ProductPricingLineView[];
  /** Certificates of a new sale; their nominals are in every total. */
  certificates: CertificatePricingLine[];
  /** Abonements of a new sale; their prices are in every total. */
  abonements: AbonementPricingLine[];
  listTotalAmount: Prisma.Decimal;
  subtotalAmount: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  promoCode: PromoCodeResult | null;
}

import { Prisma } from '@prisma/client';

/**
 * Lines of an order bonuses may pay, after all discounts (docs/loyalty-stage2-api.md, section 6):
 * services (SERVICE, BUNDLE, CUSTOM) and products net of returns. CERTIFICATE and ABONEMENT lines
 * are never here.
 */
export interface BonusEligibleBase {
  services: Prisma.Decimal;
  products: Prisma.Decimal;
}

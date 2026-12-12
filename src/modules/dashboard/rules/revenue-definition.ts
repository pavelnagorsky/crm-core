import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { RevenueSaleType } from '../enums/revenue-sale-type.enum.js';
import { RevenueKindAmount } from '../interfaces/revenue-kind-amount.interface.js';

export function revenue(
  services: Prisma.Decimal,
  products: Prisma.Decimal,
  loyaltyAdjustment: Prisma.Decimal,
): Prisma.Decimal {
  return services.plus(products).plus(loyaltyAdjustment);
}

export function avgCheck(
  totalRevenue: Prisma.Decimal,
  visits: number,
): Prisma.Decimal {
  return visits > 0
    ? MoneyUtils.quantize(totalRevenue.div(visits))
    : MoneyUtils.decimal(0);
}

/**
 * Loyalty sales are shown in their own rows, net of the money paid back at a void, from the same
 * parts as the adjustment (`LoyaltyRevenueByType`). What was paid by certificates is the only
 * gap between them: it is already revenue on the certificate row, so it comes off the service and
 * product rows by their shares, and the four rows always reconcile to total revenue.
 */
export function revenueByKind(
  services: Prisma.Decimal,
  products: Prisma.Decimal,
  certificateSales: Prisma.Decimal,
  abonementSales: Prisma.Decimal,
  loyaltyAdjustment: Prisma.Decimal,
): RevenueKindAmount[] {
  const loyaltySales = certificateSales.plus(abonementSales);
  const loyaltyOffset = loyaltySales.minus(loyaltyAdjustment);
  const goodsRevenue = services.plus(products);
  const serviceOffset = goodsRevenue.isZero()
    ? loyaltyOffset
    : MoneyUtils.quantize(loyaltyOffset.mul(services).div(goodsRevenue));
  const productOffset = loyaltyOffset.minus(serviceOffset);

  return [
    { kind: RevenueSaleType.SERVICE, revenue: services.minus(serviceOffset) },
    { kind: RevenueSaleType.PRODUCT, revenue: products.minus(productOffset) },
    { kind: RevenueSaleType.CERTIFICATE, revenue: certificateSales },
    { kind: RevenueSaleType.ABONEMENT, revenue: abonementSales },
  ];
}

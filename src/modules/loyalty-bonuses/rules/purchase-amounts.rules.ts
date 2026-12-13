import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PurchaseAmounts } from '../interfaces/purchase-amounts.interface.js';
import { PurchaseSource } from '../interfaces/purchase-source.interface.js';

/**
 * The amount columns of a purchase (docs/loyalty-stage2-api.md, section 3): active when the source
 * is live and has a client; money = services + products - certificates and bonuses, never below 0,
 * and 0 for an inactive purchase.
 */
export function purchaseAmounts(source: PurchaseSource): PurchaseAmounts {
  const active = source.live && source.clientId !== null;
  const servicesAmount = source.services.plus(source.prepaid);
  const total = servicesAmount.plus(source.products);
  return {
    active,
    servicesAmount,
    prepaidAmount: source.prepaid,
    productsAmount: source.products,
    nonMoneyAmount: source.nonMoney,
    spendAmount: active
      ? Prisma.Decimal.max(0, total.minus(source.nonMoney))
      : MoneyUtils.decimal(0),
  };
}

/**
 * The share of a purchase paid with money: certificates and bonuses come off services and products
 * in proportion. 0 for an empty purchase.
 */
export function moneyShare(
  amounts: Pick<PurchaseAmounts, 'servicesAmount' | 'productsAmount' | 'spendAmount'>,
): Prisma.Decimal {
  const total = amounts.servicesAmount.plus(amounts.productsAmount);
  return total.isZero() ? MoneyUtils.decimal(0) : amounts.spendAmount.div(total);
}

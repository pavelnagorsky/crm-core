import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';

/** Cabinet money with two digits: «45,00 BYN». Tool answers are staff-facing text. */
export function moneyText(
  amount: Prisma.Decimal | string | number,
  currency: string,
): string {
  return MoneyUtils.formatCurrency(MoneyUtils.format(amount), currency);
}

import { Prisma } from '@prisma/client';
import { PurchaseAccrualRule } from '../../interfaces/purchase-accrual-rule.interface.js';
import { PurchaseAmounts } from '../../interfaces/purchase-amounts.interface.js';
import { bonusTarget } from '../../rules/bonus-accrual.rules.js';
import { ReturnBonusChange } from '../interfaces/return-bonus-change.interface.js';
import { ReturnBonusRemoval } from '../interfaces/return-bonus-removal.interface.js';

/**
 * The bonus line of a return (docs/loyalty-stage2-api.md, section 3): the purchase as the return
 * leaves it, priced by its own rule snapshot. After a sync the client holds `bonusTarget` for the
 * purchase, so the take-off is the fall of the target. `balance` is the whole balance before the
 * return; the bonuses the refund gives back come first. Null - the purchase earned nothing.
 * Example: 100.00 of products at 5% earned 5; returning 40.00 leaves 3, so 2 are removed.
 */
export function returnBonusRemoval(
  purchase: PurchaseAmounts & PurchaseAccrualRule & { bonusTarget: number },
  change: Pick<ReturnBonusChange, 'productsAmount' | 'accountRefund' | 'bonusRefund'>,
  balance: number,
): ReturnBonusRemoval | null {
  if (purchase.bonusTarget <= 0) return null;
  const after: PurchaseAmounts = {
    ...purchase,
    productsAmount: Prisma.Decimal.max(0, purchase.productsAmount.minus(change.productsAmount)),
    nonMoneyAmount: Prisma.Decimal.max(0, purchase.nonMoneyAmount.minus(change.accountRefund)),
  };
  const remove = Math.max(0, purchase.bonusTarget - bonusTarget(after, purchase));
  const available = balance + change.bonusRefund.floor().toNumber();
  return { remove, removable: Math.max(0, Math.min(remove, available)) };
}

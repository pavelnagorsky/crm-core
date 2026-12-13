import {
  LoyaltyEntryKind,
  LoyaltyPurchase,
  LoyaltyPurchaseSource,
  LoyaltyRewardType,
  Prisma,
} from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LoyaltyEntryMeta } from '../../loyalty/interfaces/loyalty-entry-meta.interface.js';
import { PurchaseBonusTotal } from '../../loyalty/interfaces/purchase-bonus-total.interface.js';
import { BonusLevelData } from '../interfaces/bonus-level-data.interface.js';
import { EarnDelta } from '../interfaces/earn-delta.interface.js';
import { PurchaseAccrualRule } from '../interfaces/purchase-accrual-rule.interface.js';
import { PurchaseAmounts } from '../interfaces/purchase-amounts.interface.js';

/** The rule of a purchase made while the program is off: no bonuses, ever. */
export const NO_ACCRUAL_RULE: PurchaseAccrualRule = {
  levelId: null,
  levelName: null,
  rewardType: null,
  servicesPercent: null,
  productsPercent: null,
  earnsOnPrepaid: null,
};

/**
 * The snapshot of a purchase activated now (docs/loyalty-stage2-api.md, section 3): the level the
 * client has before this purchase raises it, with its type and percents, and the switch of
 * certificate and abonement sales. Null level - the program is off.
 */
export function accrualRule(
  level: (Pick<BonusLevelData, 'name' | 'rewardType' | 'servicesPercent' | 'productsPercent'> & {
    id: string;
  }) | null,
  earnOnPrepaidSales: boolean,
): PurchaseAccrualRule {
  if (!level) return NO_ACCRUAL_RULE;
  return {
    levelId: level.id,
    levelName: level.name,
    rewardType: level.rewardType,
    servicesPercent: level.servicesPercent,
    productsPercent: level.productsPercent,
    earnsOnPrepaid: earnOnPrepaidSales,
  };
}

/**
 * Bonuses due for a purchase now: (services × s% + products × p%) × money share, the total
 * rounded half up. Certificates and bonuses come off services and products in proportion.
 * Without `earnsOnPrepaid` certificate and abonement lines leave services before the share is
 * taken. 0 for an inactive purchase, a program that was off and a DISCOUNT level.
 */
export function bonusTarget(amounts: PurchaseAmounts, rule: PurchaseAccrualRule): number {
  if (
    !amounts.active ||
    rule.servicesPercent === null ||
    rule.productsPercent === null ||
    rule.rewardType !== LoyaltyRewardType.BONUS
  )
    return 0;
  const services = rule.earnsOnPrepaid
    ? amounts.servicesAmount
    : amounts.servicesAmount.minus(amounts.prepaidAmount);
  const total = services.plus(amounts.productsAmount);
  if (total.lte(0)) return 0;
  const money = Prisma.Decimal.max(0, total.minus(amounts.nonMoneyAmount));
  return services
    .times(rule.servicesPercent)
    .plus(amounts.productsAmount.times(rule.productsPercent))
    .times(money)
    .div(total.times(100))
    .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
    .toNumber();
}

/**
 * The EARN difference of a purchase: `earned - forgiven` is what the client effectively holds for
 * it. A rise repays the forgiven part first (those bonuses stayed with the client), the rest is a
 * plus; a fall is a take-off.
 */
export function earnDelta(target: number, earned: number, forgiven: number): EarnDelta {
  const delta = target - (earned - forgiven);
  if (delta < 0) return { line: delta, forgiven };
  const repaid = Math.min(delta, forgiven);
  return { line: delta - repaid, forgiven: forgiven - repaid };
}

/** Where and when the bonus lines of a purchase happened: its location and visit or sale. */
export function purchaseEntryMeta(
  purchase: Pick<LoyaltyPurchase, 'source' | 'bookingId' | 'orderId' | 'locationId'>,
  actor: AuditActor,
  occurredAt: Date,
): LoyaltyEntryMeta {
  return {
    occurredAt,
    actor,
    locationId: purchase.locationId,
    bookingId: purchase.source === LoyaltyPurchaseSource.BOOKING ? purchase.bookingId : null,
    orderId: purchase.source === LoyaltyPurchaseSource.ORDER ? purchase.orderId : null,
  };
}

/**
 * Lines of one kind a purchase has on the client's account: `amount` - net written, `intended` -
 * net asked for (a take-off cut to the balance counts in full, so it is never asked again).
 */
export function purchaseLineTotal(
  totals: readonly PurchaseBonusTotal[],
  clientId: string,
  kind: LoyaltyEntryKind,
  field: 'amount' | 'intended',
): number {
  return totals
    .filter((total) => total.kind === kind && total.clientId === clientId)
    .reduce((sum, total) => sum + total[field], 0);
}

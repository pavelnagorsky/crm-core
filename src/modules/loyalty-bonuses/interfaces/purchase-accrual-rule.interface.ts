import { LoyaltyRewardType, Prisma } from '@prisma/client';

/**
 * The accrual rule snapshot of a purchase (docs/loyalty-stage2-api.md, section 3), taken at its
 * first activation. All null - the program was off: the purchase never earns bonuses.
 */
export interface PurchaseAccrualRule {
  levelId: string | null;
  levelName: string | null;
  rewardType: LoyaltyRewardType | null;
  servicesPercent: Prisma.Decimal | null;
  productsPercent: Prisma.Decimal | null;
  earnsOnPrepaid: boolean | null;
}

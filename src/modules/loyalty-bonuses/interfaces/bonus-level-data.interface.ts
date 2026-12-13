import { LoyaltyRewardType, Prisma } from '@prisma/client';

/** A level of a program save, in the order of the request (ascending thresholds). */
export interface BonusLevelData {
  /** Set - an edit of this level; null - a new level. */
  id: string | null;
  name: string;
  threshold: Prisma.Decimal;
  rewardType: LoyaltyRewardType;
  servicesPercent: Prisma.Decimal;
  productsPercent: Prisma.Decimal;
}

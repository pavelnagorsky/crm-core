import { LoyaltyRewardType, Prisma } from '@prisma/client';
import { returnBonusRemoval } from './return-bonus.rules.js';

const d = (value: number) => new Prisma.Decimal(value);

/** A sale of 100.00 of products at 5%, paid with money: 5 bonuses earned. */
const purchase = (over: Partial<Parameters<typeof returnBonusRemoval>[0]> = {}) => ({
  active: true,
  servicesAmount: d(0),
  prepaidAmount: d(0),
  productsAmount: d(100),
  nonMoneyAmount: d(0),
  spendAmount: d(100),
  levelId: 'level-1',
  levelName: 'Базовый',
  rewardType: LoyaltyRewardType.BONUS,
  servicesPercent: d(5),
  productsPercent: d(5),
  earnsOnPrepaid: true,
  bonusTarget: 5,
  ...over,
});
const change = (products: number, accountRefund = 0, bonusRefund = 0) => ({
  productsAmount: d(products),
  accountRefund: d(accountRefund),
  bonusRefund: d(bonusRefund),
});

describe('returnBonusRemoval', () => {
  it('takes off the fall of the target: 40.00 of 100.00 returned leaves 3 of 5', () => {
    expect(returnBonusRemoval(purchase(), change(40), 10)).toEqual({ remove: 2, removable: 2 });
  });

  it('removes only what is left on the balance', () => {
    expect(returnBonusRemoval(purchase(), change(100), 1)).toEqual({ remove: 5, removable: 1 });
  });

  it('counts the bonuses the refund gives back before the take-off', () => {
    // 100.00 paid 20 with bonuses earned 4; returning all gives the 20 back and takes 4.
    const paid = purchase({ nonMoneyAmount: d(20), spendAmount: d(80), bonusTarget: 4 });
    expect(returnBonusRemoval(paid, change(100, 20, 20), 0)).toEqual({ remove: 4, removable: 4 });
  });

  it('is null when the purchase earned nothing', () => {
    expect(returnBonusRemoval(purchase({ bonusTarget: 0 }), change(40), 10)).toBeNull();
  });

  it('removes nothing when the target holds', () => {
    expect(returnBonusRemoval(purchase(), change(1), 10)).toEqual({ remove: 0, removable: 0 });
  });
});

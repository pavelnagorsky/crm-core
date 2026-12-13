import { LoyaltyRewardType, Prisma } from '@prisma/client';
import { PurchaseAccrualRule } from '../interfaces/purchase-accrual-rule.interface.js';
import { PurchaseAmounts } from '../interfaces/purchase-amounts.interface.js';
import { bonusTarget, earnDelta, NO_ACCRUAL_RULE } from './bonus-accrual.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

const BASE: PurchaseAccrualRule = {
  levelId: 'l0',
  levelName: 'Базовый',
  rewardType: LoyaltyRewardType.BONUS,
  servicesPercent: d('5'),
  productsPercent: d('3'),
  earnsOnPrepaid: true,
};

function amounts(overrides: Partial<PurchaseAmounts> = {}): PurchaseAmounts {
  const servicesAmount = overrides.servicesAmount ?? d('47.50');
  const productsAmount = overrides.productsAmount ?? d('30');
  const nonMoneyAmount = overrides.nonMoneyAmount ?? d('40');
  return {
    active: true,
    servicesAmount,
    prepaidAmount: d('0'),
    productsAmount,
    nonMoneyAmount,
    spendAmount: Prisma.Decimal.max(0, servicesAmount.plus(productsAmount).minus(nonMoneyAmount)),
    ...overrides,
  };
}

describe('bonusTarget', () => {
  it('takes the certificate part off services and products in proportion (contract example)', () => {
    // (47.50 × 5% + 30 × 3%) × 37.50 / 77.50 = 1.58 -> 2
    expect(bonusTarget(amounts(), BASE)).toBe(2);
  });

  it('rounds the total half up, not the lines', () => {
    expect(bonusTarget(amounts({ servicesAmount: d('10'), productsAmount: d('0'), nonMoneyAmount: d('0') }), BASE)).toBe(1);
    expect(bonusTarget(amounts({ servicesAmount: d('9.80'), productsAmount: d('0'), nonMoneyAmount: d('0') }), BASE)).toBe(0);
  });

  it('gives nothing for an inactive purchase, a program that was off and a discount level', () => {
    expect(bonusTarget(amounts({ active: false }), BASE)).toBe(0);
    expect(bonusTarget(amounts(), NO_ACCRUAL_RULE)).toBe(0);
    expect(bonusTarget(amounts(), { ...BASE, rewardType: LoyaltyRewardType.DISCOUNT })).toBe(0);
  });

  it('earns on a certificate or abonement sale only with the switch on', () => {
    const sale = amounts({
      servicesAmount: d('200'),
      prepaidAmount: d('200'),
      productsAmount: d('0'),
      nonMoneyAmount: d('0'),
    });
    expect(bonusTarget(sale, BASE)).toBe(10);
    expect(bonusTarget(sale, { ...BASE, earnsOnPrepaid: false })).toBe(0);
    // With a product in the sale: bonuses from the product only.
    const mixed = amounts({
      servicesAmount: d('200'),
      prepaidAmount: d('200'),
      productsAmount: d('30'),
      nonMoneyAmount: d('0'),
    });
    expect(bonusTarget(mixed, { ...BASE, earnsOnPrepaid: false })).toBe(1);
  });
});

describe('earnDelta', () => {
  it('adds and takes the difference', () => {
    expect(earnDelta(10, 0, 0)).toEqual({ line: 10, forgiven: 0 });
    expect(earnDelta(4, 10, 0)).toEqual({ line: -6, forgiven: 0 });
    expect(earnDelta(10, 10, 0)).toEqual({ line: 0, forgiven: 0 });
  });

  it('repays the forgiven part before a plus', () => {
    // Earned 10, cut to 0 with 4 on the balance: 6 lines left, 6 forgiven.
    expect(earnDelta(10, 6, 6)).toEqual({ line: 4, forgiven: 0 });
    expect(earnDelta(3, 6, 6)).toEqual({ line: 0, forgiven: 3 });
    expect(earnDelta(0, 6, 3)).toEqual({ line: -3, forgiven: 3 });
  });
});

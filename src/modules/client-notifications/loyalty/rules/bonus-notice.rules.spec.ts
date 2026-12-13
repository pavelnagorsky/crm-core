import { LoyaltyRewardType, Prisma } from '@prisma/client';
import { bonusCountLabel, bonusNumberLabel, levelRewardLabel } from './bonus-notice.rules.js';

const nb = ' ';

describe('bonus notice rules', () => {
  it('bonuses with the noun in the right form', () => {
    expect(bonusCountLabel(1)).toBe('1 бонус');
    expect(bonusCountLabel(3)).toBe('3 бонуса');
    expect(bonusCountLabel(15)).toBe('15 бонусов');
    expect(bonusCountLabel(21)).toBe('21 бонус');
    expect(bonusCountLabel(1250)).toBe(`1${nb}250 бонусов`);
    expect(bonusNumberLabel(123)).toBe('123');
  });

  it('the reward of a level: a discount or a bonus percent', () => {
    const level = (rewardType: LoyaltyRewardType, services: string, products: string) => ({
      rewardType,
      servicesPercent: new Prisma.Decimal(services),
      productsPercent: new Prisma.Decimal(products),
    });
    expect(levelRewardLabel(level(LoyaltyRewardType.DISCOUNT, '10.00', '5.00'))).toBe(
      'скидка 10% на услуги',
    );
    expect(levelRewardLabel(level(LoyaltyRewardType.BONUS, '2.50', '0'))).toBe('2,5% бонусами');
    expect(levelRewardLabel(level(LoyaltyRewardType.DISCOUNT, '0', '7'))).toBe(
      'скидка 7% на товары',
    );
  });
});

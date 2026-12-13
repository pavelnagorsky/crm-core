import { LoyaltyRewardType, Prisma } from '@prisma/client';
import { BonusProgramWithLevels } from '../interfaces/bonus-program-with-levels.interface.js';
import { accountLevel, burnsSoon, nextLevel } from './bonus-account-view.rules.js';

function level(id: string, sortOrder: number, threshold: string) {
  return {
    id,
    brandId: 'b',
    sortOrder,
    name: id,
    threshold: new Prisma.Decimal(threshold),
    rewardType: LoyaltyRewardType.BONUS,
    servicesPercent: new Prisma.Decimal(5),
    productsPercent: new Prisma.Decimal(0),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

const program = {
  levels: [level('base', 0, '0'), level('silver', 1, '500'), level('gold', 2, '1500')],
} as unknown as BonusProgramWithLevels;

describe('bonus account view rules', () => {
  it('an account without a level is on the first level; no program - no level', () => {
    expect(accountLevel(program, null)?.id).toBe('base');
    expect(accountLevel(program, 'gold')?.id).toBe('gold');
    expect(accountLevel(null, null)).toBeNull();
  });

  it('the next level and what is left to it, not below 0', () => {
    const base = accountLevel(program, null);
    expect(nextLevel(program, base, new Prisma.Decimal('120'))).toEqual({
      name: 'silver',
      threshold: '500.00',
      remaining: '380.00',
    });
    expect(nextLevel(program, base, new Prisma.Decimal('900'))?.remaining).toBe('0.00');
    expect(nextLevel(program, accountLevel(program, 'gold'), new Prisma.Decimal('0'))).toBeNull();
  });

  it('burns soon within 14 days', () => {
    expect(burnsSoon('2026-12-27', '2026-12-13')).toBe(true);
    expect(burnsSoon('2026-12-28', '2026-12-13')).toBe(false);
    expect(burnsSoon(null, '2026-12-13')).toBe(false);
  });
});

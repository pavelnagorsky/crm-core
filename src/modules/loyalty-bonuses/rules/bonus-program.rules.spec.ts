import { LoyaltyLevel, LoyaltyRewardType, Prisma } from '@prisma/client';
import { LoyaltyLevelsInvalidReason } from '../enums/loyalty-levels-invalid-reason.enum.js';
import { BonusLevelData } from '../interfaces/bonus-level-data.interface.js';
import {
  levelsInvalidReason,
  levelThresholdsChanged,
  planLevels,
} from './bonus-program.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

function level(overrides: Partial<BonusLevelData> = {}): BonusLevelData {
  return {
    id: null,
    name: 'Базовый',
    threshold: d('0'),
    rewardType: LoyaltyRewardType.BONUS,
    servicesPercent: d('5'),
    productsPercent: d('3'),
    ...overrides,
  };
}

function saved(id: string, threshold: string): LoyaltyLevel {
  return {
    id,
    brandId: 'b',
    sortOrder: 0,
    name: id,
    threshold: d(threshold),
    rewardType: LoyaltyRewardType.BONUS,
    servicesPercent: d('5'),
    productsPercent: d('3'),
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

describe('levelsInvalidReason', () => {
  it('accepts a single first level at 0', () => {
    expect(levelsInvalidReason([level()], new Set())).toBeNull();
  });

  it('wants the first level from 0', () => {
    expect(levelsInvalidReason([level({ threshold: d('10') })], new Set())).toBe(
      LoyaltyLevelsInvalidReason.FIRST_NOT_ZERO,
    );
  });

  it('wants strictly ascending thresholds', () => {
    const levels = [
      level(),
      level({ name: 'Серебро', threshold: d('500') }),
      level({ name: 'Золото', threshold: d('500') }),
    ];
    expect(levelsInvalidReason(levels, new Set())).toBe(
      LoyaltyLevelsInvalidReason.NOT_ASCENDING,
    );
  });

  it('compares names trimmed and case-insensitive', () => {
    const levels = [level({ name: 'VIP' }), level({ name: ' vip ', threshold: d('1') })];
    expect(levelsInvalidReason(levels, new Set())).toBe(
      LoyaltyLevelsInvalidReason.DUPLICATE_NAME,
    );
  });

  it('refuses ids of other programs and repeated ids', () => {
    expect(levelsInvalidReason([level({ id: 'x' })], new Set(['a']))).toBe(
      LoyaltyLevelsInvalidReason.UNKNOWN_ID,
    );
    const twice = [level({ id: 'a' }), level({ id: 'a', name: 'B', threshold: d('1') })];
    expect(levelsInvalidReason(twice, new Set(['a']))).toBe(
      LoyaltyLevelsInvalidReason.UNKNOWN_ID,
    );
  });
});

describe('planLevels', () => {
  it('drops the saved levels the request no longer has', () => {
    const plan = planLevels(
      [saved('a', '0'), saved('b', '500')],
      [level({ id: 'a' }), level({ name: 'Новый', threshold: d('900') })],
    );
    expect(plan.deletedIds).toEqual(['b']);
    expect(plan.levels).toHaveLength(2);
  });
});

describe('levelThresholdsChanged', () => {
  it('ignores names and percents, sees thresholds and the level set', () => {
    const before = [saved('a', '0'), saved('b', '500')];
    expect(
      levelThresholdsChanged(before, [
        { ...saved('a', '0'), name: 'Новое', servicesPercent: d('7') },
        saved('b', '500.00'),
      ]),
    ).toBe(false);
    expect(levelThresholdsChanged(before, [saved('a', '0'), saved('b', '400')])).toBe(true);
    expect(levelThresholdsChanged(before, [saved('a', '0')])).toBe(true);
  });
});

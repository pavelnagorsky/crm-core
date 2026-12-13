import { LoyaltyLevel, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BONUS_NOTICE_DAYS } from '../constants/loyalty-bonuses.constants.js';
import { BonusNextLevel } from '../interfaces/bonus-next-level.interface.js';
import { BonusProgramWithLevels } from '../interfaces/bonus-program-with-levels.interface.js';

/** The level of an account: its own, or the first level of the program; null without a program. */
export function accountLevel(
  program: BonusProgramWithLevels | null,
  levelId: string | null,
): LoyaltyLevel | null {
  if (!program) return null;
  return program.levels.find((level) => level.id === levelId) ?? program.levels[0] ?? null;
}

/** The level right above `level` and what is left to reach it by the sum of 12 months. */
export function nextLevel(
  program: BonusProgramWithLevels | null,
  level: LoyaltyLevel | null,
  spend: Prisma.Decimal,
): BonusNextLevel | null {
  if (!program || !level) return null;
  const next = program.levels.find((candidate) => candidate.sortOrder > level.sortOrder);
  if (!next) return null;
  const left = next.threshold.minus(spend);
  return {
    name: next.name,
    threshold: MoneyUtils.format(next.threshold),
    remaining: MoneyUtils.format(left.gt(0) ? left : 0),
  };
}

/** The balance burns within 14 days of today. */
export function burnsSoon(burnOn: string | null, today: string): boolean {
  return burnOn !== null && burnOn <= TimeUtils.addDaysStr(today, BONUS_NOTICE_DAYS);
}

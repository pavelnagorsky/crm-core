import { LoyaltyLevel, Prisma } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BONUS_LEVEL_MONTHS } from '../constants/loyalty-bonuses.constants.js';
import { BonusLevelWindow } from '../interfaces/bonus-level-window.interface.js';

/** `YYYY-MM-DD` moved by whole months, the day clamped to the month (31 Mar - 1 month = 28/29 Feb). */
export function addMonthsToDay(day: string, months: number): string {
  return TimeUtils.dateOnlyStr(
    TimeUtils.addMonthsInTz(TimeUtils.dateOnly(day), months, 'UTC'),
  );
}

/**
 * Purchases that count towards a level on `today` (docs/loyalty-stage2-api.md, section 4): days in
 * (today - 12 months, today] of the brand zone, not before `countPurchasesFrom`.
 */
export function levelWindow(
  today: string,
  countPurchasesFrom: Date,
  timezone: string,
): BonusLevelWindow {
  const windowStart = TimeUtils.addDaysStr(
    addMonthsToDay(today, -BONUS_LEVEL_MONTHS),
    1,
  );
  const countFrom = TimeUtils.dateOnlyStr(countPurchasesFrom);
  const from = windowStart > countFrom ? windowStart : countFrom;
  return {
    from: TimeUtils.zonedDateStart(from, timezone),
    to: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(today, 1), timezone),
  };
}

/** The day a level reached on `today` is reviewed. */
export function levelReviewDay(today: string): string {
  return addMonthsToDay(today, BONUS_LEVEL_MONTHS);
}

/**
 * The level a sum of 12 months gives: the one with the highest threshold not above it. `levels`
 * go by ascending threshold and the first starts at 0, so there is always one.
 */
export function levelForSpend<T extends Pick<LoyaltyLevel, 'threshold'>>(
  levels: readonly T[],
  spend: Prisma.Decimal,
): T {
  let found = levels[0];
  for (const level of levels) if (level.threshold.lte(spend)) found = level;
  return found;
}

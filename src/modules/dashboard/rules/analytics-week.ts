import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';

/** Full weeks before this one that make the usual week. */
export const USUAL_WEEKS = 4;

export interface WeekDayMoney {
  /** YYYY-MM-DD in the location zone. */
  date: string;
  /** Revenue of the day by the analytics rule: completed services, products, loyalty. */
  earned: Prisma.Decimal;
  /** Services of the visits still ahead (pending and confirmed). */
  booked: Prisma.Decimal;
}

/** Monday of the week of `day` (YYYY-MM-DD). */
export function weekMonday(day: string): string {
  const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay();
  return TimeUtils.addDaysStr(day, -((weekday + 6) % 7));
}

/**
 * The usual week: the average revenue of the full weeks right before `monday`, at most
 * `USUAL_WEEKS`, only those that start on or after the first day with data. Null without one.
 */
export function usualWeek(
  monday: string,
  earnedByDay: ReadonlyMap<string, Prisma.Decimal>,
  dataSince: string | null,
): { amount: Prisma.Decimal; weeks: number } | null {
  if (!dataSince) return null;
  const sums: Prisma.Decimal[] = [];
  for (let week = 1; week <= USUAL_WEEKS; week += 1) {
    const start = TimeUtils.addDaysStr(monday, -7 * week);
    if (start < dataSince) break;
    let sum = MoneyUtils.decimal(0);
    for (let day = 0; day < 7; day += 1)
      sum = sum.plus(earnedByDay.get(TimeUtils.addDaysStr(start, day)) ?? 0);
    sums.push(sum);
  }
  if (!sums.length) return null;
  const total = sums.reduce((sum, value) => sum.plus(value), MoneyUtils.decimal(0));
  return { amount: MoneyUtils.quantize(total.div(sums.length)), weeks: sums.length };
}

/** The seven days of the week from `monday`: earned up to today, booked from today on. */
export function weekDays(
  monday: string,
  today: string,
  earnedByDay: ReadonlyMap<string, Prisma.Decimal>,
  bookedByDay: ReadonlyMap<string, Prisma.Decimal>,
): WeekDayMoney[] {
  const zero = MoneyUtils.decimal(0);
  return Array.from({ length: 7 }, (_, index) => {
    const date = TimeUtils.addDaysStr(monday, index);
    return {
      date,
      earned: date <= today ? (earnedByDay.get(date) ?? zero) : zero,
      booked: date >= today ? (bookedByDay.get(date) ?? zero) : zero,
    };
  });
}

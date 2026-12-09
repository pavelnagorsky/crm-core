import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientBirthdayWindow } from '../enums/client-birthday-window.enum.js';

const LEAP_DAY = 229;
const DAY_BEFORE_LEAP_DAY = 228;

/** Days of each birthday window, today included. */
export const BIRTHDAY_WINDOW_DAYS: Record<ClientBirthdayWindow, number> = {
  [ClientBirthdayWindow.WEEK]: 7,
  [ClientBirthdayWindow.MONTH]: 30,
};

/** Stores a calendar birthday as MMDD so it can be searched across years. */
export function birthMonthDay(date: Date | null | undefined): number | null {
  if (!date) return null;
  return (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
}

/**
 * The MMDD values of the window from `today`. In a year without 29 February, a birthday on it
 * is celebrated on the 28th, so the 28th brings 229 along.
 */
export function birthdayWindowMonthDays(
  today: string,
  window: ClientBirthdayWindow,
): number[] {
  const days = TimeUtils.enumerateDates(
    today,
    TimeUtils.addDaysStr(today, BIRTHDAY_WINDOW_DAYS[window] - 1),
  );
  const monthDays = days.map((day) => birthMonthDay(TimeUtils.dateOnly(day))!);
  const withLeapDay = days.some(
    (day) =>
      birthMonthDay(TimeUtils.dateOnly(day)) === DAY_BEFORE_LEAP_DAY &&
      !isLeapYear(Number(day.slice(0, 4))),
  );
  return [...new Set(withLeapDay ? [...monthDays, LEAP_DAY] : monthDays)];
}

/** The next birthday from `today`, today included, `YYYY-MM-DD`; 29 February is the 28th in other years. */
export function nextBirthday(birthDate: Date | null, today: string): string | null {
  if (!birthDate) return null;
  const year = Number(today.slice(0, 4));
  const thisYear = birthdayIn(birthDate, year);
  return thisYear >= today ? thisYear : birthdayIn(birthDate, year + 1);
}

/** Full years on `today`; null without a birth date. */
export function ageOn(birthDate: Date | null, today: string): number | null {
  if (!birthDate) return null;
  const year = Number(today.slice(0, 4));
  const years = year - birthDate.getUTCFullYear();
  return birthdayIn(birthDate, year) <= today ? years : years - 1;
}

function birthdayIn(birthDate: Date, year: number): string {
  const month = birthDate.getUTCMonth() + 1;
  const day =
    month === 2 && birthDate.getUTCDate() === 29 && !isLeapYear(year)
      ? 28
      : birthDate.getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

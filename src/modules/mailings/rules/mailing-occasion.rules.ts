import { TimeUtils } from '../../../shared/time/time.utils.js';
import { MAILING_CATCH_UP_DAYS } from '../constants/mailing.constants.js';
import { MailingBirthdayTarget } from '../interfaces/mailing-birthday-target.interface.js';
import { MailingRepeatItem } from '../interfaces/mailing-repeat-item.interface.js';

/** Birthdays as stored on the client (`Client.birthMonthDay`, MMDD). */
const FEB_28 = 228;
const FEB_29 = 229;

/**
 * Days whose occasions a pass on `today` handles (docs/mailings-plan.md, section 4): back to
 * 3 days for a missed pass, never before the day the scenario was turned on. Null when the
 * scenario was turned on after `today`.
 */
export function mailingWindow(
  today: string,
  enabledDay: string | null,
): { from: string; to: string } | null {
  const catchUp = TimeUtils.addDaysStr(today, -MAILING_CATCH_UP_DAYS);
  const from = enabledDay && enabledDay > catchUp ? enabledDay : catchUp;
  return from <= today ? { from, to: today } : null;
}

export function inWindow(day: string, window: { from: string; to: string }): boolean {
  return day >= window.from && day <= window.to;
}

/**
 * The service «Пора повторить» reminds of: the shortest interval among the services of the
 * visit, the first one on a tie. Null when no service has an interval.
 */
export function repeatService(
  items: readonly MailingRepeatItem[],
): (MailingRepeatItem & { intervalDays: number }) | null {
  let best: (MailingRepeatItem & { intervalDays: number }) | null = null;
  for (const item of items) {
    if (item.intervalDays === null) continue;
    if (!best || item.intervalDays < best.intervalDays)
      best = { ...item, intervalDays: item.intervalDays };
  }
  return best;
}

/** «Пора повторить»: the visit day plus the interval. */
export function repeatDueDay(visitDay: string, intervalDays: number): string {
  return TimeUtils.addDaysStr(visitDay, intervalDays);
}

/**
 * «Давно не был»: the day the client was due (the visit day plus the shortest interval of its
 * services, the visit day itself without one) plus N.
 */
export function lapsedDueDay(
  visitDay: string,
  shortestIntervalDays: number | null,
  days: number,
): string {
  return TimeUtils.addDaysStr(visitDay, (shortestIntervalDays ?? 0) + days);
}

/**
 * «День рождения»: for every day of the window, the birthdays N days later. Feb 29 is greeted
 * on Feb 28 in a non-leap year. The occasion key is the year of the birthday, so a window
 * across the new year greets the next year's birthdays under the next year.
 */
export function birthdayTargets(
  window: { from: string; to: string },
  daysBefore: number,
): MailingBirthdayTarget[] {
  return TimeUtils.enumerateDates(window.from, window.to).map((day) => {
    const target = TimeUtils.addDaysStr(day, daysBefore);
    const year = Number(target.slice(0, 4));
    const monthDay = Number(target.slice(5, 7)) * 100 + Number(target.slice(8, 10));
    const monthDays =
      monthDay === FEB_28 && !isLeapYear(year) ? [FEB_28, FEB_29] : [monthDay];
    return { day, monthDays, year };
  });
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ActivityDay } from '../interfaces/activity-day.interface.js';
import { ActivityWeek } from '../interfaces/activity-week.interface.js';

/** The `weeks` last weeks up to the one of `today`, from Monday, empty weeks included. */
export function weeklyActivity(
  days: readonly ActivityDay[],
  today: string,
  weeks: number,
): ActivityWeek[] {
  const first = TimeUtils.addDaysStr(mondayOf(today), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, index) => {
    const weekStart = TimeUtils.addDaysStr(first, 7 * index);
    const next = TimeUtils.addDaysStr(weekStart, 7);
    const week = { weekStart, bookings: 0, online: 0, sales: 0 };
    for (const day of days) {
      if (day.day < weekStart || day.day >= next) continue;
      week.bookings += day.bookings;
      week.online += day.online;
      week.sales += day.sales;
    }
    return week;
  });
}

export function mondayOf(day: string): string {
  const weekday = TimeUtils.dateOnly(day).getUTCDay() || 7;
  return TimeUtils.addDaysStr(day, 1 - weekday);
}

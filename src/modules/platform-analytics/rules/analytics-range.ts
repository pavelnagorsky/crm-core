import { TimeUtils } from '../../../shared/time/time.utils.js';
import { DEFAULT_ADMIN_TIMEZONE as ZONE } from '../../notifications/constants/email-admin.constants.js';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsDays } from '../interfaces/analytics-days.interface.js';
import { AnalyticsRange } from '../interfaces/analytics-range.interface.js';

/** Whole days in Minsk, today included. `start`: the first moment of the data, for all the time. */
export function analyticsRange(
  period: AnalyticsPeriod,
  now: Date,
  start: Date,
): AnalyticsRange {
  const today = TimeUtils.zonedDateStr(now, ZONE);
  switch (period) {
    case AnalyticsPeriod.DAYS_30:
      return lastDays(period, today, 30);
    case AnalyticsPeriod.DAYS_90:
      return lastDays(period, today, 90);
    case AnalyticsPeriod.MONTHS_12: {
      // This month and the 11 before it, against the same days a year earlier.
      const yearEarlier = (day: string) => {
        const date = TimeUtils.zonedDateStart(day, ZONE);
        return TimeUtils.zonedDateStr(
          TimeUtils.addMonthsInTz(date, -12, ZONE),
          ZONE,
        );
      };
      const month = `${today.slice(0, 7)}-01`;
      const first = TimeUtils.zonedDateStr(
        TimeUtils.addMonthsInTz(
          TimeUtils.zonedDateStart(month, ZONE),
          -11,
          ZONE,
        ),
        ZONE,
      );
      return {
        period,
        ...days(first, today),
        previous: days(yearEarlier(first), yearEarlier(today)),
      };
    }
    case AnalyticsPeriod.ALL:
      return {
        period,
        ...days(TimeUtils.zonedDateStr(start, ZONE), today),
        previous: null,
      };
  }
}

/** `yyyy-MM` of every month the range touches. */
export function monthsOf({ firstDay, lastDay }: AnalyticsDays): string[] {
  const months: string[] = [];
  for (
    let month = firstDay.slice(0, 7);
    month <= lastDay.slice(0, 7);
    month = TimeUtils.addDaysStr(`${month}-01`, 31).slice(0, 7)
  )
    months.push(month);
  return months;
}

function lastDays(
  period: AnalyticsPeriod,
  today: string,
  count: number,
): AnalyticsRange {
  const first = TimeUtils.addDaysStr(today, 1 - count);
  return {
    period,
    ...days(first, today),
    previous: days(
      TimeUtils.addDaysStr(first, -count),
      TimeUtils.addDaysStr(first, -1),
    ),
  };
}

function days(firstDay: string, lastDay: string): AnalyticsDays {
  const { gte, lt } = TimeUtils.zonedDaysRange(firstDay, lastDay, ZONE);
  return { firstDay, lastDay, from: gte!, to: lt! };
}

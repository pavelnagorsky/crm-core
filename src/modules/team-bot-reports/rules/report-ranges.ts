import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ReportPeriod } from '../enums/report-period.enum.js';
import { ComparedRange } from '../interfaces/compared-range.interface.js';
import { ReportRange } from '../interfaces/report-range.interface.js';

const WEEK_DAYS = 7;

export function reportRange(period: ReportPeriod, today: string): ReportRange {
  switch (period) {
    case ReportPeriod.TODAY:
      return { from: today, to: today };
    case ReportPeriod.YESTERDAY: {
      const day = TimeUtils.addDaysStr(today, -1);
      return { from: day, to: day };
    }
    case ReportPeriod.WEEK: {
      const [year, month, date] = today.split('-').map(Number);
      const weekday = TimeUtils.isoWeekday(year, month, date);
      return { from: TimeUtils.addDaysStr(today, 1 - weekday), to: today };
    }
    case ReportPeriod.MONTH:
      return { from: `${today.slice(0, 8)}01`, to: today };
  }
}

/** A day is compared with the same weekday: Saturday with Monday says nothing. */
export function comparedRange(
  period: ReportPeriod,
  { from, to }: ReportRange,
  timezone: string,
  now: Date,
): ComparedRange {
  const isMonth = period === ReportPeriod.MONTH;
  const first = isMonth ? monthBefore(from) : weekBefore(from);
  const last = isMonth ? monthBefore(to) : weekBefore(to);
  const end =
    period === ReportPeriod.YESTERDAY
      ? TimeUtils.zonedDateStart(TimeUtils.addDaysStr(last, 1), timezone)
      : TimeUtils.localToUtc(
          `${last}T${TimeUtils.minutesToHHmm(TimeUtils.dateToMinutes(now, timezone))}:00`,
          timezone,
        );
  return { from: TimeUtils.zonedDateStart(first, timezone), to: end };
}

const weekBefore = (day: string) => TimeUtils.addDaysStr(day, -WEEK_DAYS);

/** The same date a month before; the 31st is compared with the last day of a shorter month. */
function monthBefore(day: string): string {
  const lastOfPrevious = TimeUtils.addDaysStr(`${day.slice(0, 8)}01`, -1);
  const date = Math.min(Number(day.slice(8)), Number(lastOfPrevious.slice(8)));
  return `${lastOfPrevious.slice(0, 8)}${String(date).padStart(2, '0')}`;
}

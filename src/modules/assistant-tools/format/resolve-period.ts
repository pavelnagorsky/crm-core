import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ToolPeriod } from '../enums/tool-period.enum.js';
import { ResolvedPeriod } from '../interfaces/resolved-period.interface.js';

interface PeriodInput {
  period: ToolPeriod;
  from?: string;
  to?: string;
}

/** Monday of the week of `day`. */
function weekStart(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return TimeUtils.addDaysStr(day, 1 - TimeUtils.isoWeekday(y, m, d));
}

function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

function addMonths(monthFirstDay: string, months: number): string {
  const [y, m] = monthFirstDay.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

/**
 * Days of a period word in the location time zone, `to` exclusive. Reports cut future days off (`allowFuture` false):
 * a period that reaches today ends tomorrow and is called unfinished. Returns null for a custom period without
 * valid dates.
 */
export function resolvePeriod(
  input: PeriodInput,
  timezone: string,
  now: Date,
  allowFuture = false,
): ResolvedPeriod | null {
  const today = TimeUtils.zonedDateStr(now, timezone);
  const tomorrow = TimeUtils.addDaysStr(today, 1);
  let from: string;
  let toExclusive: string;
  switch (input.period) {
    case ToolPeriod.TODAY:
      [from, toExclusive] = [today, tomorrow];
      break;
    case ToolPeriod.YESTERDAY:
      [from, toExclusive] = [TimeUtils.addDaysStr(today, -1), today];
      break;
    case ToolPeriod.THIS_WEEK:
      from = weekStart(today);
      toExclusive = TimeUtils.addDaysStr(from, 7);
      break;
    case ToolPeriod.LAST_WEEK:
      toExclusive = weekStart(today);
      from = TimeUtils.addDaysStr(toExclusive, -7);
      break;
    case ToolPeriod.THIS_MONTH:
      from = monthStart(today);
      toExclusive = addMonths(from, 1);
      break;
    case ToolPeriod.LAST_MONTH:
      toExclusive = monthStart(today);
      from = addMonths(toExclusive, -1);
      break;
    case ToolPeriod.LAST_7_DAYS:
      [from, toExclusive] = [TimeUtils.addDaysStr(today, -6), tomorrow];
      break;
    case ToolPeriod.LAST_30_DAYS:
      [from, toExclusive] = [TimeUtils.addDaysStr(today, -29), tomorrow];
      break;
    case ToolPeriod.CUSTOM:
      if (!input.from || !input.to || input.from > input.to) return null;
      [from, toExclusive] = [input.from, TimeUtils.addDaysStr(input.to, 1)];
      break;
  }
  let cut = false;
  if (!allowFuture && toExclusive > tomorrow) {
    toExclusive = tomorrow;
    cut = true;
  }
  if (from >= toExclusive) return null;
  return { from, toExclusive, unfinished: toExclusive > today, cut };
}

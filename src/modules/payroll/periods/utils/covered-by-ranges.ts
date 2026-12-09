import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { LockedPayrollRange } from '../interfaces/locked-payroll-range.interface.js';

/** Whether the calendar day (`YYYY-MM-DD`) lies in one of the ranges, ends included. */
export function coveredByRanges(
  ranges: readonly LockedPayrollRange[],
  day: string,
): boolean {
  return ranges.some(
    (range) =>
      TimeUtils.dateOnlyStr(range.startDate) <= day &&
      day <= TimeUtils.dateOnlyStr(range.endDate),
  );
}

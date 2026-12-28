import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BillingPeriodCalculator } from '../compute/billing-period.calculator.js';

/** The same period right before: whole calendar months are compared with whole months, the rest by length. */
export function previousPeriod(
  from: Date,
  to: Date,
  timezone: string,
): { from: Date; to: Date } {
  if (!isMonthStart(from, timezone) || !isMonthStart(to, timezone))
    return {
      from: new Date(from.getTime() * 2 - to.getTime()),
      to: from,
    };
  const start = TimeUtils.toZonedParts(from, timezone);
  const end = TimeUtils.toZonedParts(to, timezone);
  const months = (end.year - start.year) * 12 + end.month - start.month;
  return { from: TimeUtils.addMonthsInTz(from, -months, timezone), to: from };
}

function isMonthStart(date: Date, timezone: string): boolean {
  return (
    TimeUtils.toZonedParts(date, timezone).day === 1 &&
    BillingPeriodCalculator.dayStart(date, timezone).getTime() ===
      date.getTime()
  );
}

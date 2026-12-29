import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { BillingPeriodCalculator } from '../../../compute/billing-period.calculator.js';
import { SubscriptionStateCalculator } from '../../../compute/subscription-state.calculator.js';

interface Dated {
  startsAt: Date;
  endsAt: Date;
}

/** Paid days that come after a refunded payment. */
export class ChainShift {
  private constructor() {}

  /** Moved earlier by whole days to `cutAt`, or to today when it has passed. Their length and order stay. */
  static closer<T extends Dated>(
    chain: readonly T[],
    cutAt: Date,
    now: Date,
    timezone: string,
  ): T[] {
    const [first] = chain;
    if (!first) return [];
    const today = BillingPeriodCalculator.dayStart(now, timezone);
    const target = cutAt > today ? cutAt : today;
    const days = SubscriptionStateCalculator.calendarDaysBetween(
      target,
      first.startsAt,
      timezone,
    );
    if (!days) return [...chain];
    const moved = (date: Date) => TimeUtils.addDaysInTz(date, -days, timezone);
    return chain.map((item) => ({
      ...item,
      startsAt: moved(item.startsAt),
      endsAt: moved(item.endsAt),
    }));
  }
}

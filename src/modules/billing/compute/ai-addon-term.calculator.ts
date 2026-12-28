import { AiAddonPeriod } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AiAddonMonth } from '../interfaces/ai-addon-month.interface.js';
import { AiAddonTerms } from '../interfaces/ai-addon-terms.interface.js';
import { BillingPeriodCalculator } from './billing-period.calculator.js';
import { SubscriptionStateCalculator } from './subscription-state.calculator.js';

type Span = Pick<AiAddonPeriod, 'startsAt' | 'endsAt'>;

/** Dates of a paid feature of the AI: the trial, the paid months and the grace days after them. */
export class AiAddonTermCalculator {
  private constructor() {}

  static isTrialRunning({ addon }: AiAddonTerms, now: Date): boolean {
    return !!addon?.trialEndsAt && addon.trialEndsAt > now;
  }

  /** The month that goes on now and the ones paid ahead. */
  static remaining({ months }: AiAddonTerms, now: Date): AiAddonMonth[] {
    return months.filter(({ endsAt }) => endsAt > now);
  }

  /** The same grace days as of the plan; null: nothing was paid. A trial has none. */
  static graceEndsAt({
    months,
    settings,
    subscription,
  }: AiAddonTerms): Date | null {
    const last = months.at(-1);
    return last
      ? TimeUtils.addDaysInTz(
          last.endsAt,
          settings.graceDays,
          subscription.timezone,
        )
      : null;
  }

  /** From when a payment counts: after the paid months, after the trial or from the day of the payment. */
  static nextStart(terms: AiAddonTerms, paidAt: Date, now: Date): Date {
    const { addon, months, subscription } = terms;
    const last = months.at(-1);
    if (last && paidAt < AiAddonTermCalculator.graceEndsAt(terms)!)
      return last.endsAt;
    const trialEndsAt = addon?.trialEndsAt;
    if (trialEndsAt && trialEndsAt > now) return trialEndsAt;
    // Its dialogues ran out while the payment was on its way.
    const from = trialEndsAt && trialEndsAt > paidAt ? trialEndsAt : paidAt;
    return BillingPeriodCalculator.dayStart(from, subscription.timezone);
  }

  /** `count` months in a row from `start`: January 31, February 28, March 31. */
  static months(
    start: Date,
    count: number,
    { months, subscription: { timezone } }: AiAddonTerms,
  ): Span[] {
    const last = months.at(-1);
    const anchorDay =
      last?.endsAt.getTime() === start.getTime()
        ? AiAddonTermCalculator.anchorDay(last, timezone)
        : dayOf(start, timezone);
    const bound = (index: number) =>
      index
        ? TimeUtils.addMonthsAnchoredInTz(start, index, anchorDay, timezone)
        : start;
    return Array.from({ length: count }, (_, index) => ({
      startsAt: bound(index),
      endsAt: bound(index + 1),
    }));
  }

  /** Months that waited for the end of the trial, moved to start today. Their length stays. */
  static startingToday<T extends Span>(
    months: readonly T[],
    now: Date,
    timezone: string,
  ): T[] {
    const today = BillingPeriodCalculator.dayStart(now, timezone);
    const [first] = months;
    if (!first || first.startsAt <= today) return [];
    const days = SubscriptionStateCalculator.calendarDaysBetween(
      today,
      first.startsAt,
      timezone,
    );
    return months.map((month) => ({
      ...month,
      startsAt: TimeUtils.addDaysInTz(month.startsAt, -days, timezone),
      endsAt: TimeUtils.addDaysInTz(month.endsAt, -days, timezone),
    }));
  }

  /** The day a chain of months keeps to. A month given longer by an administrator starts it anew from its end. */
  private static anchorDay({ startsAt, endsAt }: Span, timezone: string) {
    const endDay = dayOf(endsAt, timezone);
    const day = Math.max(dayOf(startsAt, timezone), endDay);
    const whole = TimeUtils.addMonthsAnchoredInTz(startsAt, 1, day, timezone);
    return whole.getTime() === endsAt.getTime() ? day : endDay;
  }
}

function dayOf(date: Date, timezone: string): number {
  return TimeUtils.toZonedParts(date, timezone).day;
}

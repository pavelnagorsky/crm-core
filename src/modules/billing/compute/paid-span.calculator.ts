import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaidSpan } from '../interfaces/paid-span.interface.js';
import { SpanConversion } from '../interfaces/span-conversion.interface.js';
import { BillingPeriodCalculator } from './billing-period.calculator.js';

/** Which payment has paid for which days of the plan (docs/online-payments-tech-plan.md, section 9). */
export class PaidSpanCalculator {
  private constructor() {}

  /**
   * The spans that are not over at `from`, after the remainder has moved to another plan: the used part of the current
   * one keeps its price, the rest is stretched to the new end and costs what the new plan does.
   */
  static convert(
    spans: readonly PaidSpan[],
    { from, paidUntil, monthlyPrice, timezone }: SpanConversion,
  ): PaidSpan[] {
    const left = spans.filter(({ endsAt }) => endsAt > from);
    if (!left.length) return [];
    const [first] = left;
    const last = left.at(-1)!;
    const today = BillingPeriodCalculator.dayStart(from, timezone);
    const cut = first.startsAt > today ? first.startsAt : today;
    const ratio = new Prisma.Decimal(paidUntil.getTime() - from.getTime()).div(
      last.endsAt.getTime() - from.getTime(),
    );
    const moved = (date: Date) =>
      BillingPeriodCalculator.dayStart(
        new Date(
          from.getTime() +
            ratio
              .mul(date.getTime() - from.getTime())
              .round()
              .toNumber(),
        ),
        timezone,
      );
    const converted: PaidSpan[] =
      cut > first.startsAt ? [{ ...first, endsAt: cut }] : [];
    let startsAt = cut;
    for (const span of left) {
      const endsAt = span === last ? paidUntil : moved(span.endsAt);
      // Less than a day of a dearer plan.
      if (endsAt <= startsAt) continue;
      converted.push({
        ...span,
        startsAt,
        endsAt,
        monthlyPrice:
          span.monthlyPrice &&
          (monthlyPrice ?? MoneyUtils.quantize(span.monthlyPrice.div(ratio))),
      });
      startsAt = endsAt;
    }
    return converted;
  }
}

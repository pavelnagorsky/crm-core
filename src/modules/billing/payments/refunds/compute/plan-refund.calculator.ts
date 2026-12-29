import { PaymentRefundAccess, Prisma } from '@prisma/client';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { PaidSpan } from '../../../interfaces/paid-span.interface.js';
import { StartedMonth } from '../interfaces/started-month.interface.js';
import { ChainShift } from './chain-shift.js';

/** A refund of a payment for the plan, by the days it has paid for. `spans` are of the whole subscription, in order. */
export class PlanRefundCalculator {
  private constructor() {}

  /** Each month costs what a month of the plan of its first day did. Null: no days of the payment are known. */
  static startedMonths(
    spans: readonly PaidSpan[],
    paymentId: string,
    letterAt: Date,
    timezone: string,
  ): StartedMonth[] | null {
    const own = ownSpans(spans, paymentId);
    if (!own.length) return null;
    const { startsAt } = own[0];
    const { endsAt } = own.at(-1)!;
    const bound = PlanRefundCalculator.monthBounds(startsAt, endsAt, timezone);
    const started: StartedMonth[] = [];
    for (let index = 0; ; index += 1) {
      const from = bound(index);
      if (from >= endsAt || from > letterAt) return started;
      const next = bound(index + 1);
      started.push({
        startsAt: from,
        endsAt: next < endsAt ? next : endsAt,
        price:
          own.find((span) => span.startsAt <= from && span.endsAt > from)
            ?.monthlyPrice ?? new Prisma.Decimal(0),
      });
    }
  }

  /** The spans after a refund. What follows the payment comes earlier, but never before today. */
  static cut(
    spans: readonly PaidSpan[],
    paymentId: string,
    access: PaymentRefundAccess,
    started: readonly StartedMonth[] | null,
    now: Date,
    timezone: string,
  ): PaidSpan[] {
    const own = ownSpans(spans, paymentId);
    if (!own.length || access === PaymentRefundAccess.KEEP) return [...spans];
    const cutAt =
      (access === PaymentRefundAccess.MONTH_END && started?.at(-1)?.endsAt) ||
      own[0].startsAt;
    const isAfter = ({ startsAt }: PaidSpan) => startsAt >= own.at(-1)!.endsAt;
    const others = spans.filter((span) => !own.includes(span));
    return [
      ...others.filter((span) => !isAfter(span)),
      ...own
        .filter(({ startsAt }) => startsAt < cutAt)
        .map((span) => ({
          ...span,
          endsAt: span.endsAt < cutAt ? span.endsAt : cutAt,
        })),
      ...ChainShift.closer(others.filter(isAfter), cutAt, now, timezone),
    ];
  }

  /** Bounds of the months from `startsAt`, on the day of the month that leads to `endsAt`: January 31, February 28. */
  private static monthBounds(
    startsAt: Date,
    endsAt: Date,
    timezone: string,
  ): (index: number) => Date {
    const dayOf = (date: Date) => TimeUtils.toZonedParts(date, timezone).day;
    const walk = (anchorDay: number) => (index: number) =>
      index
        ? TimeUtils.addMonthsAnchoredInTz(startsAt, index, anchorDay, timezone)
        : startsAt;
    const latest = walk(Math.max(dayOf(startsAt), dayOf(endsAt)));
    let index = 1;
    while (latest(index) < endsAt) index += 1;
    return latest(index).getTime() === endsAt.getTime()
      ? latest
      : walk(dayOf(startsAt));
  }
}

const ownSpans = (spans: readonly PaidSpan[], paymentId: string) =>
  spans.filter((span) => span.paymentId === paymentId);

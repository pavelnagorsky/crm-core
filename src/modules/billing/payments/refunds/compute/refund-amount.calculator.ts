import { Prisma } from '@prisma/client';
import { RefundCalculation } from '../interfaces/refund-calculation.interface.js';
import { RefundLine } from '../interfaces/refund-line.interface.js';
import { StartedMonth } from '../interfaces/started-month.interface.js';

const ZERO = new Prisma.Decimal(0);

/** The rule of docs/online-payments-tech-plan.md, section 9: what was paid without the months that have begun. */
export class RefundAmountCalculator {
  private constructor() {}

  /** `started` null: what the payment has bought is not known by months, so an administrator counts by hand. */
  static of(
    paid: Prisma.Decimal,
    started: readonly StartedMonth[] | null,
    refunded: Prisma.Decimal,
  ): RefundCalculation {
    if (!started) return { paid, lines: [], refunded, amount: ZERO };
    const used = started.reduce((sum, { price }) => sum.plus(price), ZERO);
    return {
      paid,
      lines: RefundAmountCalculator.lines(started),
      refunded,
      amount: Prisma.Decimal.max(ZERO, paid.minus(used).minus(refunded)),
    };
  }

  /** Months in a row of one price are one line. */
  private static lines(started: readonly StartedMonth[]): RefundLine[] {
    const lines: RefundLine[] = [];
    for (const { startsAt, endsAt, price } of started) {
      const last = lines.at(-1);
      if (
        last?.price.eq(price) &&
        last.endsAt.getTime() === startsAt.getTime()
      ) {
        last.endsAt = endsAt;
        last.months += 1;
      } else lines.push({ startsAt, endsAt, months: 1, price });
    }
    return lines;
  }
}

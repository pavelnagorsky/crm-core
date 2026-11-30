import { Prisma } from '@prisma/client';

/** Average rating with one decimal, half up; null without reviews. */
export function reviewAverage(count: number, ratingSum: number): number | null {
  if (count === 0) return null;
  return new Prisma.Decimal(ratingSum)
    .div(count)
    .toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP)
    .toNumber();
}

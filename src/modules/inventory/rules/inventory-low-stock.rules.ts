import { Prisma } from '@prisma/client';

/**
 * The stock went from above the minimum to it or below: the moment staff hear about it. Staying low
 * is not news, so the next notice needs the stock to rise above the minimum first. A product
 * without a minimum (0) is announced when it runs out.
 */
export function fellToMinimum(
  before: Prisma.Decimal,
  after: Prisma.Decimal,
  reorderLevel: Prisma.Decimal,
): boolean {
  return before.gt(reorderLevel) && after.lte(reorderLevel);
}

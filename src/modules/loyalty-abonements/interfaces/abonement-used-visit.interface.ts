import { Prisma } from '@prisma/client';

/**
 * A visit that stays used, for the refund preview: a net VISIT of a booking item (`listPrice` of
 * the item) or a manual write-off (the counter visit price), with the money it took (`value`,
 * positive).
 */
export interface AbonementUsedVisit {
  visits: number;
  value: Prisma.Decimal;
  regularPrice: Prisma.Decimal;
}

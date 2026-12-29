import { Prisma } from '@prisma/client';

/** Started months of one price that stay paid: «17 октября - 16 января, 3 месяца по 29,00 BYN». */
export interface RefundLine {
  startsAt: Date;
  endsAt: Date;
  months: number;
  /** Of a month. */
  price: Prisma.Decimal;
}

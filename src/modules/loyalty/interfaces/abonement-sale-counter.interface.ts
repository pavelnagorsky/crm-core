import { Prisma } from '@prisma/client';

/** A counter an abonement gets at the sale: snapshot of its template line. */
export interface AbonementSaleCounter {
  templateLineId: string;
  title: string;
  visits: number;
  /** See `abonementVisitPrices`. */
  visitPrice: Prisma.Decimal;
}

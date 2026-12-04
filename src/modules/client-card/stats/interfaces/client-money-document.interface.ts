import { Prisma } from '@prisma/client';

/** A completed visit or a sale of the client: what the money of the card is made of. */
export interface ClientMoneyDocument {
  isVisit: boolean;
  locationId: string;
  currency: string;
  /** Start of the visit, date of the sale. */
  at: Date;
  services: Prisma.Decimal;
  /** Sold products net of returns. */
  products: Prisma.Decimal;
  discount: Prisma.Decimal;
  returns: Prisma.Decimal;
  returnedLines: number;
}

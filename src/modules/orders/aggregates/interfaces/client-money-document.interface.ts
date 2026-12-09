import { Prisma } from '@prisma/client';

/** One completed visit or sale in the money view of a client. */
export interface ClientMoneyDocument {
  isVisit: boolean;
  locationId: string;
  currency: string;
  at: Date;
  services: Prisma.Decimal;
  products: Prisma.Decimal;
  discount: Prisma.Decimal;
  returns: Prisma.Decimal;
  returnedLines: number;
}

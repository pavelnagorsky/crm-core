import { Prisma } from '@prisma/client';

/** A completed visit or a sale of the client: what the money of the card is made of. */
export interface ClientMoneyDocument {
  isVisit: boolean;
  /** Order that holds the payments; null for a visit without an order. */
  orderId: string | null;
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
  /** Amount due and not paid in a state the payment rules count as unpaid; 0 otherwise. */
  unpaid: Prisma.Decimal;
}

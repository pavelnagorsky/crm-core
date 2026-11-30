import { Prisma, ProductUnit } from '@prisma/client';

/** A sold product line of a client with its posted returns. */
export interface ClientProductRow {
  /** Order line id. */
  id: string;
  orderId: string;
  locationId: string;
  currency: string;
  /** Start of the visit for a product of a completed visit, the date of the order otherwise. */
  occurredAt: Date;
  title: string;
  quantity: Prisma.Decimal;
  unit: ProductUnit | null;
  returnedQuantity: Prisma.Decimal;
  returned: Prisma.Decimal;
  /** Line total minus returns. */
  amount: Prisma.Decimal;
  /** The completed visit the product was sold in; null for a sale. */
  bookingId: string | null;
}

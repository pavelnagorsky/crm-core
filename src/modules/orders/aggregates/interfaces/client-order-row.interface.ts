import { Prisma } from '@prisma/client';

/** The product part of an order of a client: confirmed product lines and their posted returns. */
export interface ClientOrderRow {
  orderId: string;
  /** The booking of a visit order; null for a sale. */
  bookingId: string | null;
  locationId: string;
  occurredAt: Date;
  /** Sold products net of posted returns. */
  products: Prisma.Decimal;
  /** Sum of `discountTotal` of the lines without their own price, returns not deducted. */
  discount: Prisma.Decimal;
  /** Posted returns of the product lines. */
  returns: Prisma.Decimal;
  /** Product lines with a posted return. */
  returnedLines: number;
}

import { Prisma, ProductUnit } from '@prisma/client';

/** A product the client bought in one location, net of posted returns. */
export interface ClientProductTopRow {
  id: string | null;
  title: string;
  unit: ProductUnit | null;
  locationId: string;
  quantity: Prisma.Decimal;
  amount: Prisma.Decimal;
  lastAt: Date;
}

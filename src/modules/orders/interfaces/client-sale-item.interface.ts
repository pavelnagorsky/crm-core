import { Prisma, ProductUnit } from '@prisma/client';

/** A product line of a sale in the client history. */
export interface ClientSaleItem {
  title: string;
  quantity: Prisma.Decimal;
  returnedQuantity: Prisma.Decimal;
  unit: ProductUnit | null;
}

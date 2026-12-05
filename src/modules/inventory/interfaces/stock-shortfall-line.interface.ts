import { ProductUnit } from '@prisma/client';

/** A product the stock lacks for an operation: `responseValue.lines` of the 409. */
export interface StockShortfallLine {
  productId: string;
  productName: string;
  unit: ProductUnit;
  /** Decimal string in the product unit. */
  missingQuantity: string;
}

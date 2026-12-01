import { ProductUnit } from '@prisma/client';

/** A checked row. Of a connected product - the card values. Money and quantities are canonical strings. */
export interface ProductImportValues {
  name: string;
  categoryName: string | null;
  categoryIsNew: boolean;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  isForSale: boolean;
  isForInternalUse: boolean;
  description: string | null;
  retailPrice: string | null;
  reorderLevel: string;
  /** Null: nothing to receive. */
  quantity: string | null;
  unitCost: string | null;
  totalCost: string | null;
}

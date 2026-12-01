import { ProductUnit } from '@prisma/client';

/** A product to create (with its category) or to connect to the location. */
export interface ProductImportLine {
  id: string;
  isNew: boolean;
  name: string;
  categoryName: string | null;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  isForSale: boolean;
  isForInternalUse: boolean;
  description: string | null;
  retailPrice: string | null;
  reorderLevel: string;
  quantity: string | null;
  unitCost: string | null;
}

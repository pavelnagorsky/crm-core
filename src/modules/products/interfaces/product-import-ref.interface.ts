import { ProductStatus, ProductUnit } from '@prisma/client';

/** A brand product as the import of a location sees it. */
export interface ProductImportRef {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  status: ProductStatus;
  isForSale: boolean;
  isForInternalUse: boolean;
  categoryName: string | null;
  /** The product has settings in the location, in any status. */
  inLocation: boolean;
}

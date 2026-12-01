import { ProductImportRowError } from '../enums/product-import-row-error.enum.js';

export interface ProductImportError {
  row: number;
  column: string | null;
  value: string | null;
  code: ProductImportRowError;
}

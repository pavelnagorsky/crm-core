import { ProductImportColumn } from '../enums/product-import-column.enum.js';
import { ProductImportSheetRow } from './product-import-sheet-row.interface.js';

export interface ProductImportSheet {
  /** Headers as written in the file. */
  headers: Record<ProductImportColumn, string>;
  rows: ProductImportSheetRow[];
}

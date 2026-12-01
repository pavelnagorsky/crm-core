import { ProductImportColumn } from '../enums/product-import-column.enum.js';

export interface ProductImportSheetRow {
  /** Row number as Excel shows it. */
  row: number;
  cells: Record<ProductImportColumn, string>;
}

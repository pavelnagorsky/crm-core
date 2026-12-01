import { ProductImportLine } from './product-import-line.interface.js';

export interface ImportedProductLine extends ProductImportLine {
  productLocationId: string;
}

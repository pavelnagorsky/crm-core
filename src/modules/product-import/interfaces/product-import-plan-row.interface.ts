import { ProductImportAction } from '../enums/product-import-action.enum.js';
import { ProductImportError } from './product-import-error.interface.js';
import { ProductImportMatch } from './product-import-match.interface.js';
import { ProductImportValues } from './product-import-values.interface.js';

export interface ProductImportPlanRow {
  row: number;
  action: ProductImportAction;
  /** The matched brand product (CONNECT, SKIPPED). */
  productId: string | null;
  match: ProductImportMatch | null;
  /** Set for CREATE, CONNECT and SIMILAR. */
  values: ProductImportValues | null;
  errors: ProductImportError[];
}

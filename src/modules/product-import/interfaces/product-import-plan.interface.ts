import { ProductImportPlanRow } from './product-import-plan-row.interface.js';

export interface ProductImportPlan {
  rows: ProductImportPlanRow[];
  /** The file has stock, the user may not receive it. */
  stockSkipped: boolean;
}

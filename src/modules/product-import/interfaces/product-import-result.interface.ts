import { ProductImportReceipt } from './product-import-receipt.interface.js';

export interface ProductImportResult {
  created: number;
  connected: number;
  similarSkipped: number;
  skipped: number;
  errors: number;
  receipts: ProductImportReceipt[];
}

import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { ProductPurpose } from '../../products/enums/product-purpose.enum.js';
import { InventorySearchOrderBy } from '../enums/inventory-search-order-by.enum.js';

/** The filters and order of the stock list, without a page. */
export interface InventoryStockExportFilter {
  search?: string;
  productIds?: string[];
  purpose?: ProductPurpose;
  categoryIds?: string[];
  supplierId?: string;
  /** Stock on hand with no sales and no write-offs for 90 days. */
  deadStock?: boolean;
  lowStock?: boolean;
  outOfStock?: boolean;
  orderBy?: InventorySearchOrderBy;
  orderDirection?: OrderDirection;
}

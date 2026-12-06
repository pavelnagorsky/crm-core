import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { InventoryMovementOrderBy } from '../enums/inventory-movement-order-by.enum.js';
import { InventoryMovementType } from '../enums/inventory-movement-type.enum.js';

/** The filters and order of a product's movement list, without a page. */
export interface InventoryMovementExportFilter {
  type?: InventoryMovementType;
  from?: string;
  to?: string;
  orderBy?: InventoryMovementOrderBy;
  orderDirection?: OrderDirection;
}

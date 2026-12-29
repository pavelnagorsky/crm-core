import { InventoryBalanceView } from '../../inventory/interfaces/inventory-balance-view.interface.js';

export interface StockReport {
  /** What ends first goes first. */
  products: InventoryBalanceView[];
  total: number;
  url: string;
}

import { ProductSalesProductRow } from '../../../orders/aggregates/interfaces/product-sales-product-row.interface.js';
import { ProductStockRow } from '../../../orders/aggregates/interfaces/product-stock-row.interface.js';

export interface ProductReportRow {
  productId: string;
  name: string;
  qty: number;
  revenue: number;
  profit: number | null;
  stock: number | null;
  lowStock: boolean;
}

/**
 * Products by revenue. Profit is the revenue minus the cost of the sold lines, null while some line has no cost.
 * A tracked product is low on stock when a reorder level is set and the stock has reached it.
 */
export function productReportRows(
  sales: readonly ProductSalesProductRow[],
  stock: readonly ProductStockRow[],
): ProductReportRow[] {
  const stockBy = new Map(stock.map((row) => [row.productId, row]));
  return sales
    .map((row) => {
      const revenue = row.revenue.toNumber();
      const level = stockBy.get(row.productId);
      const onHand = level?.quantity.toNumber() ?? null;
      return {
        productId: row.productId,
        name: row.title,
        qty: row.quantity.toNumber(),
        revenue: +revenue.toFixed(2),
        profit: row.cost === null ? null : +(revenue - row.cost.toNumber()).toFixed(2),
        stock: onHand,
        lowStock: level !== undefined && level.reorderLevel.gt(0) && level.quantity.lte(level.reorderLevel),
      };
    })
    .sort((left, right) => right.revenue - left.revenue || left.name.localeCompare(right.name));
}

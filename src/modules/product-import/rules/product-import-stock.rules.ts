import { Prisma, ProductUnit } from '@prisma/client';
import { fitsDecimal } from '../../../shared/database/columns/fits-decimal.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ProductImportColumn } from '../enums/product-import-column.enum.js';
import { ProductImportRowError } from '../enums/product-import-row-error.enum.js';
import { ProductImportValues } from '../interfaces/product-import-values.interface.js';
import { parseDecimalCell } from './product-import-cell.rules.js';

type Stock = Pick<ProductImportValues, 'quantity' | 'unitCost' | 'totalCost'>;

/** The stock a row receives; a stock needs a purchase cost, zero included. */
export function readImportStock(
  cells: Record<ProductImportColumn, string>,
  unit: ProductUnit,
  fail: (column: ProductImportColumn, code: ProductImportRowError) => void,
): Stock {
  const none: Stock = { quantity: null, unitCost: null, totalCost: null };
  const quantity = parseDecimalCell(cells[ProductImportColumn.QUANTITY], 14, 3);
  const cost = parseDecimalCell(cells[ProductImportColumn.COST], 12, 2);
  if (quantity === undefined)
    fail(ProductImportColumn.QUANTITY, ProductImportRowError.QUANTITY_INVALID);
  if (cost === undefined)
    fail(ProductImportColumn.COST, ProductImportRowError.COST_INVALID);
  if (quantity == null || new Prisma.Decimal(quantity).isZero()) return none;
  if (unit === ProductUnit.PIECE && !new Prisma.Decimal(quantity).isInteger())
    fail(
      ProductImportColumn.QUANTITY,
      ProductImportRowError.QUANTITY_NOT_INTEGER,
    );
  if (cost === null)
    fail(ProductImportColumn.COST, ProductImportRowError.COST_REQUIRED);
  if (cost == null) return none;
  const total = MoneyUtils.quantize(new Prisma.Decimal(quantity).mul(cost));
  if (!fitsDecimal(total, 14, 2)) {
    fail(ProductImportColumn.QUANTITY, ProductImportRowError.QUANTITY_INVALID);
    return none;
  }
  return { quantity, unitCost: cost, totalCost: MoneyUtils.format(total) };
}

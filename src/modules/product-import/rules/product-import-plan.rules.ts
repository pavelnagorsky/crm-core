import { ProductStatus, ProductUnit } from '@prisma/client';
import regularExpressions from '../../../shared/regular-expressions.js';
import { ProductImportRef } from '../../products/interfaces/product-import-ref.interface.js';
import {
  PRODUCT_IMPORT_PURPOSES,
  PRODUCT_IMPORT_UNITS,
} from '../constants/product-import.constants.js';
import { ProductImportAction } from '../enums/product-import-action.enum.js';
import { ProductImportColumn as C } from '../enums/product-import-column.enum.js';
import { ProductImportRowError as E } from '../enums/product-import-row-error.enum.js';
import { ProductImportCatalog } from '../interfaces/product-import-catalog.interface.js';
import { ProductImportError } from '../interfaces/product-import-error.interface.js';
import { ProductImportMatch } from '../interfaces/product-import-match.interface.js';
import { ProductImportPlanRow } from '../interfaces/product-import-plan-row.interface.js';
import { ProductImportPlan } from '../interfaces/product-import-plan.interface.js';
import { ProductImportSheetRow } from '../interfaces/product-import-sheet-row.interface.js';
import { ProductImportSheet } from '../interfaces/product-import-sheet.interface.js';
import { ProductImportValues } from '../interfaces/product-import-values.interface.js';
import {
  importKey,
  isCellError,
  isCorruptedBarcode,
  parseDecimalCell,
} from './product-import-cell.rules.js';
import { readImportStock } from './product-import-stock.rules.js';

const NAME_MAX = 150;
const CODE_MAX = 80;
const DESCRIPTION_MAX = 2000;

const UNITS = new Map(
  Object.values(ProductUnit).flatMap((unit) =>
    PRODUCT_IMPORT_UNITS[unit].map((name) => [name, unit] as const),
  ),
);
const PURPOSES = new Map(
  PRODUCT_IMPORT_PURPOSES.flatMap((purpose) =>
    purpose.names.map((name) => [name, purpose] as const),
  ),
);

/** Codes are stored in upper case. */
const codeKey = (text: string) => text.trim().toUpperCase();

/** Values that stand in more than one row. */
function repeated(
  rows: readonly ProductImportSheetRow[],
  column: C,
): ReadonlySet<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { cells } of rows) {
    const key = codeKey(cells[column]);
    if (!key) continue;
    if (seen.has(key)) twice.add(key);
    seen.add(key);
  }
  return twice;
}

/**
 * Decides what the import does with every row of the file (docs/product-import-api.md). Without
 * `canReceive` stock and cost cells are not read.
 */
export function planProductImport(
  sheet: ProductImportSheet,
  catalog: ProductImportCatalog,
  canReceive: boolean,
): ProductImportPlan {
  const bySku = new Map<string, ProductImportRef>();
  const byBarcode = new Map<string, ProductImportRef>();
  const byName = new Map<string, ProductImportRef>();
  for (const product of catalog.products) {
    if (product.sku) bySku.set(codeKey(product.sku), product);
    if (product.barcode) byBarcode.set(codeKey(product.barcode), product);
    const key = importKey(product.name);
    if (!byName.has(key)) byName.set(key, product);
  }
  const categories = new Map(
    catalog.categories.map(({ name }) => [importKey(name), name]),
  );
  const newCategories = new Map<string, string>();
  const repeatedSkus = repeated(sheet.rows, C.SKU);
  const repeatedBarcodes = repeated(sheet.rows, C.BARCODE);
  const usedProducts = new Set<string>();
  const usedNames = new Map<string, ProductImportMatch>();
  let hasStock = false;

  const planRow = ({
    row,
    cells,
  }: ProductImportSheetRow): ProductImportPlanRow => {
    const errors: ProductImportError[] = [];
    const fail = (column: C, code: E) =>
      errors.push({
        row,
        column: sheet.headers[column],
        value: cells[column].slice(0, 100) || null,
        code,
      });
    const checkText = (
      column: C,
      text: string | null,
      max: number,
      code: E,
    ) => {
      if (text && isCellError(text)) fail(column, E.CELL_ERROR);
      else if (text && text.length > max) fail(column, code);
      else return true;
      return false;
    };
    const done = (
      action: ProductImportAction,
      productId: string | null = null,
      values: ProductImportValues | null = null,
      match: ProductImportMatch | null = null,
    ): ProductImportPlanRow =>
      errors.length > 0
        ? {
            row,
            action: ProductImportAction.ERROR,
            productId: null,
            match: null,
            values: null,
            errors,
          }
        : { row, action, productId, match, values, errors };

    const sku = codeKey(cells[C.SKU]);
    const barcode = codeKey(cells[C.BARCODE]);
    if (
      checkText(C.SKU, sku, CODE_MAX, E.SKU_TOO_LONG) &&
      repeatedSkus.has(sku)
    )
      fail(C.SKU, E.DUPLICATE_SKU);
    if (checkText(C.BARCODE, barcode, CODE_MAX, E.BARCODE_TOO_LONG)) {
      if (isCorruptedBarcode(barcode)) fail(C.BARCODE, E.BARCODE_CORRUPTED);
      else if (repeatedBarcodes.has(barcode))
        fail(C.BARCODE, E.DUPLICATE_BARCODE);
    }

    const skuRef = sku ? bySku.get(sku) : undefined;
    const barcodeRef = barcode ? byBarcode.get(barcode) : undefined;
    if (skuRef && barcodeRef && skuRef.id !== barcodeRef.id) {
      fail(C.SKU, E.MATCH_CONFLICT);
      return done(ProductImportAction.ERROR);
    }
    const ref = skuRef ?? barcodeRef;
    if (ref && errors.length === 0) {
      if (usedProducts.has(ref.id)) {
        fail(skuRef ? C.SKU : C.BARCODE, E.DUPLICATE_PRODUCT);
        return done(ProductImportAction.ERROR);
      }
      usedProducts.add(ref.id);
    }
    if (ref?.inLocation) return done(ProductImportAction.SKIPPED, ref.id);
    if (ref && ref.status !== ProductStatus.ACTIVE)
      fail(C.NAME, E.PRODUCT_INACTIVE);

    const unitText = importKey(cells[C.UNIT]).replace(
      regularExpressions.trailingDots,
      '',
    );
    const unitCell = unitText ? UNITS.get(unitText) : undefined;
    if (unitText && !unitCell) fail(C.UNIT, E.UNIT_INVALID);
    if (ref && unitCell && unitCell !== ref.unit) fail(C.UNIT, E.UNIT_MISMATCH);
    const unit = ref?.unit ?? unitCell ?? ProductUnit.PIECE;
    const purpose = ref ?? PURPOSES.get(importKey(cells[C.PURPOSE]));
    if (!purpose) fail(C.PURPOSE, E.PURPOSE_INVALID);

    const card = ref
      ? {
          name: ref.name,
          categoryName: ref.categoryName,
          sku: ref.sku,
          barcode: ref.barcode,
          description: null,
        }
      : {
          name: cells[C.NAME].trim(),
          categoryName: cells[C.CATEGORY].trim() || null,
          sku: sku || null,
          barcode: barcode || null,
          description: cells[C.DESCRIPTION].trim() || null,
        };
    if (!ref) {
      if (!card.name) fail(C.NAME, E.NAME_REQUIRED);
      checkText(C.NAME, card.name, NAME_MAX, E.NAME_TOO_LONG);
      checkText(C.CATEGORY, card.categoryName, NAME_MAX, E.CATEGORY_TOO_LONG);
      checkText(
        C.DESCRIPTION,
        card.description,
        DESCRIPTION_MAX,
        E.DESCRIPTION_TOO_LONG,
      );
    }

    let retailPrice: string | null = null;
    if (purpose?.isForSale) {
      const price = parseDecimalCell(cells[C.PRICE], 10, 2);
      if (price === undefined) fail(C.PRICE, E.PRICE_INVALID);
      else if (price === null) fail(C.PRICE, E.PRICE_REQUIRED);
      else retailPrice = price;
    }
    const reorderLevel = parseDecimalCell(cells[C.REORDER_LEVEL], 14, 3);
    if (reorderLevel === undefined)
      fail(C.REORDER_LEVEL, E.REORDER_LEVEL_INVALID);
    const stock = canReceive
      ? readImportStock(cells, unit, fail)
      : { quantity: null, unitCost: null, totalCost: null };
    if (errors.length > 0 || !purpose) return done(ProductImportAction.ERROR);
    if (Number(parseDecimalCell(cells[C.QUANTITY], 14, 3) ?? 0) > 0)
      hasStock = true;

    let { categoryName } = card;
    let categoryIsNew = false;
    if (!ref && categoryName) {
      const key = importKey(categoryName);
      const existing = categories.get(key);
      categoryIsNew = existing === undefined;
      categoryName = existing ?? newCategories.get(key) ?? categoryName;
      if (categoryIsNew) newCategories.set(key, categoryName);
    }
    const values: ProductImportValues = {
      ...card,
      categoryName,
      categoryIsNew,
      unit,
      isForSale: purpose.isForSale,
      isForInternalUse: purpose.isForInternalUse,
      retailPrice,
      reorderLevel: reorderLevel ?? '0.000',
      ...stock,
    };
    if (ref) return done(ProductImportAction.CONNECT, ref.id, values);

    const nameKey = importKey(card.name);
    const product = byName.get(nameKey);
    const match = product
      ? { name: product.name, sku: product.sku, row: null }
      : (usedNames.get(nameKey) ?? null);
    if (!usedNames.has(nameKey))
      usedNames.set(nameKey, { name: card.name, sku: card.sku, row });
    return match && !card.sku && !card.barcode
      ? done(ProductImportAction.SIMILAR, null, values, match)
      : done(ProductImportAction.CREATE, null, values);
  };
  const rows = sheet.rows.map(planRow);
  return { rows, stockSkipped: !canReceive && hasStock };
}

import { Prisma } from '@prisma/client';
import { fitsDecimal } from '../../../shared/database/columns/fits-decimal.js';
import regularExpressions from '../../../shared/regular-expressions.js';

const NOISE = new Prisma.Decimal('1e-6');

/** Lower case, `ё` as `е`, single inner spaces: how headers, names and categories are compared. */
export function importKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(regularExpressions.whitespaceRun, ' ');
}

/**
 * A non-negative number cell: `55`, `55,50`, `1 200`. Null for an empty cell, undefined for text
 * that is not such a number or does not fit the column. Binary noise of a spreadsheet number
 * (55.00000000000001) is rounded away.
 */
export function parseDecimalCell(
  text: string,
  precision: number,
  scale: number,
): string | null | undefined {
  const cleaned = text
    .replace(regularExpressions.whitespaceRun, '')
    .replace(',', '.');
  if (cleaned === '') return null;
  if (!regularExpressions.decimalToken.test(cleaned) || cleaned.startsWith('-'))
    return undefined;
  const value = new Prisma.Decimal(cleaned);
  const rounded = value.toDecimalPlaces(scale);
  if (
    value.minus(rounded).abs().gt(NOISE) ||
    !fitsDecimal(rounded, precision, scale)
  )
    return undefined;
  return rounded.toFixed(scale);
}

/** `4,81E+12`, or a number Excel cut to 15 digits and padded with zeros. */
export function isCorruptedBarcode(text: string): boolean {
  return (
    regularExpressions.exponentNumber.test(text) ||
    regularExpressions.roundedLongNumber.test(text)
  );
}

export function isCellError(text: string): boolean {
  return regularExpressions.spreadsheetError.test(text);
}

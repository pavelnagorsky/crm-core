import { Prisma } from '@prisma/client';
import { russianPlural } from '../../../../shared/i18n/russian-plural.js';
import { moneyText } from '../../format/money-text.js';

const WHOLE = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const ONE_DIGIT = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const QUANTITY = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

/** A whole count as people write it: «1 250». */
export function countText(value: number): string {
  return WHOLE.format(value);
}

/** A share with at most one decimal: «63%», «12,5%». */
export function percentText(value: number): string {
  return `${ONE_DIGIT.format(value)}%`;
}

/** Days with at most one decimal: «24,5». */
export function decimalText(value: number): string {
  return ONE_DIGIT.format(value);
}

/** A stock or sold quantity: «2», «1,5», «0,25». */
export function quantityText(value: Prisma.Decimal | string | number): string {
  return QUANTITY.format(Number(new Prisma.Decimal(value).toFixed(3)));
}

/** «3 визита»: a count with its word. */
export function countWord(
  value: number,
  one: string,
  few: string,
  many: string,
): string {
  return `${countText(value)} ${russianPlural(value, one, few, many)}`;
}

/** «на 9% меньше», «на 12% больше», «столько же»: the relative change of a number against the previous one. */
export function relativeChange(value: number, previous: number): string {
  if (previous === 0) return value === 0 ? 'столько же' : 'раньше не было';
  const pct = Math.round((Math.abs(value - previous) / previous) * 100);
  if (pct === 0) return value === previous ? 'столько же' : 'почти столько же';
  return `на ${pct}% ${value < previous ? 'меньше' : 'больше'}`;
}

/** «минус 810,00 BYN», «плюс 120,00 BYN»: a signed money difference. */
export function signedMoney(amount: number, currency: string): string {
  const sign = amount < 0 ? 'минус' : 'плюс';
  return `${sign} ${moneyText(Math.abs(amount).toFixed(2), currency)}`;
}

/** «Выручка: 18 420,00 BYN, было 20 240,00 BYN, на 9% меньше.» Without a previous value only the number. */
export function moneyLine(
  label: string,
  value: number,
  previous: number | null,
  currency: string,
): string {
  const head = `${label}: ${moneyText(value.toFixed(2), currency)}`;
  if (previous === null) return `${head}.`;
  return `${head}, было ${moneyText(previous.toFixed(2), currency)}, ${relativeChange(value, previous)}.`;
}

/** «Визиты: 312, было 325.» */
export function countLine(
  label: string,
  value: number,
  previous: number | null,
): string {
  const head = `${label}: ${countText(value)}`;
  return previous === null
    ? `${head}.`
    : `${head}, было ${countText(previous)}.`;
}

/** «Загрузка: 63%, было 71%.»: shares change as two values, never as points or percent of percent. */
export function percentLine(
  label: string,
  value: number,
  previous: number | null,
): string {
  const head = `${label}: ${percentText(value)}`;
  return previous === null
    ? `${head}.`
    : `${head}, было ${percentText(previous)}.`;
}

/** A line and its definition in the words of the cabinet hint: «Визиты: 312. Завершённые записи.» */
export function defined(line: string, definition: string): string {
  return `${line} ${definition}.`;
}

/** «1 день», «3 дня», «2,5 дня»: days with at most one decimal and the word that fits. */
export function daysText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (!Number.isInteger(rounded)) return `${decimalText(rounded)} дня`;
  return countWord(rounded, 'день', 'дня', 'дней');
}

/** «на 12% больше» from a cabinet change in percent; null without comparison. */
export function deltaText(deltaPct: number | null): string | null {
  if (deltaPct === null) return null;
  const pct = Math.round(Math.abs(deltaPct));
  if (pct === 0) return 'почти столько же';
  return `на ${pct}% ${deltaPct < 0 ? 'меньше' : 'больше'}`;
}

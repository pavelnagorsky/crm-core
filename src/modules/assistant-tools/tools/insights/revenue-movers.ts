import { RevenueChange } from './interfaces/revenue-change.interface.js';
import { signedMoney } from './report-text.js';

/** Changes shown per group: the biggest ones are enough to point where to look. */
const MOVERS_SHOWN = 2;

/**
 * «Что повлияло»: revenue is visits times the average check, so its change splits into the visits part at the old check
 * and the check part, which sum to the change exactly. Arithmetic, not a reason. Null without previous visits.
 */
export function revenueDrivers(
  current: { visits: number; avgCheck: number; revenue: number },
  previous: { visits: number; avgCheck: number; revenue: number },
  currency: string,
): string | null {
  if (previous.visits === 0) return null;
  const visitsPart = (current.visits - previous.visits) * previous.avgCheck;
  const checkPart = current.revenue - previous.revenue - visitsPart;
  const parts: string[] = [];
  if (current.visits !== previous.visits)
    parts.push(
      `визитов ${current.visits < previous.visits ? 'меньше' : 'больше'} - ${signedMoney(visitsPart, currency)}`,
    );
  if (Math.abs(checkPart) >= 0.005)
    parts.push(
      `средний чек ${checkPart < 0 ? 'ниже' : 'выше'} - ${signedMoney(checkPart, currency)}`,
    );
  return parts.length ? `Что повлияло: ${parts.join(', ')}.` : null;
}

/** The biggest changes first; unchanged rows are left out. */
export function biggestChanges(changes: RevenueChange[]): RevenueChange[] {
  return changes
    .filter((change) => Math.abs(change.difference) >= 0.005)
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference))
    .slice(0, MOVERS_SHOWN);
}

/** «Сотрудники: Мария - минус 900,00 BYN, Ольга - плюс 300,00 BYN.»; null with no change. */
export function changesLine(
  label: string,
  changes: RevenueChange[],
  currency: string,
): string | null {
  const shown = biggestChanges(changes);
  if (!shown.length) return null;
  const items = shown.map(
    (change) => `${change.name} - ${signedMoney(change.difference, currency)}`,
  );
  return `${label}: ${items.join(', ')}.`;
}

/** Difference of two money amounts kept in cents, so a sum of rows has no float tail. */
export function moneyDifference(current: number, previous: number): number {
  return Math.round((current - previous) * 100) / 100;
}

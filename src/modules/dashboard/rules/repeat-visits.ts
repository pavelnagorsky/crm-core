import { sharePct } from './analytics-kpi.js';

/** Share of visits by clients who had a completed visit before. */
export function repeatVisitsPct(
  newVisits: number,
  returningVisits: number,
): number {
  return sharePct(returningVisits, newVisits + returningVisits);
}

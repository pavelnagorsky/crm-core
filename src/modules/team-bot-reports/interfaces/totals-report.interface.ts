import { LocationTotals } from './location-totals.interface.js';
import { ReportRange } from './report-range.interface.js';

export interface TotalsReport {
  range: ReportRange;
  /** Null: the locations have different currencies. */
  total: LocationTotals | null;
  locations: (LocationTotals & { id: string; name: string })[];
  /** Reviews without an answer where the person may answer them. */
  reviews: { locationId: string; count: number; url: string }[];
}

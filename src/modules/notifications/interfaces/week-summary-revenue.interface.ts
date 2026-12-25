import { WeekSummaryChange } from './week-summary-change.interface.js';

/** Revenue in one currency; amounts are ready labels («4 280,00 BYN»). */
export interface WeekSummaryRevenue {
  amount: string;
  /** Null: there is nothing to compare with. */
  change: WeekSummaryChange | null;
  /** Null without visits. */
  avgCheck: string | null;
}

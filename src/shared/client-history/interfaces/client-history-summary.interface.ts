import { ClientHistoryTotal } from '../../interfaces/client-history-total.interface.js';

/** Number of rows of a history list and its totals by currency. */
export interface ClientHistorySummary {
  totalItems: number;
  totals: ClientHistoryTotal[];
}

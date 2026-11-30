import { ClientHistoryTotal } from './client-history-total.interface.js';

/** One page of a history list and the totals over the whole filter. */
export interface ClientHistoryPage<T> {
  items: T[];
  totalItems: number;
  totals: ClientHistoryTotal[];
}

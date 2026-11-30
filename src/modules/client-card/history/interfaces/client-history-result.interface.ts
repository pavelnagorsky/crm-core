import { ClientHistoryTotal } from '../../../../shared/interfaces/client-history-total.interface.js';
import { ClientHistoryEntry } from './client-history-entry.interface.js';

/** A page of a history list for the caller and the totals over the whole filter. */
export interface ClientHistoryResult<T> {
  items: ClientHistoryEntry<T>[];
  totalItems: number;
  totals: ClientHistoryTotal[];
}

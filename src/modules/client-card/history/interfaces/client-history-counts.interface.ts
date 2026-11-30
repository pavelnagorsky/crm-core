import { ClientHistoryLocation } from './client-history-location.interface.js';

/** Row counts of the four lists without filters and the locations that have any. */
export interface ClientHistoryCounts {
  bookings: number;
  sales: number;
  products: number;
  payments: number;
  locations: ClientHistoryLocation[];
}

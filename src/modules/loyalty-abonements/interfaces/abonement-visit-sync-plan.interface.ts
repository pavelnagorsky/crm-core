import { AbonementSyncItem } from './abonement-sync-item.interface.js';

/** What brings the journal of a booking to its state: reversals first, then new visits. */
export interface AbonementVisitSyncPlan {
  reverse: { bookingItemId: string; accountId: string }[];
  record: AbonementSyncItem[];
}

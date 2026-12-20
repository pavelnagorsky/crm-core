import { BlockConflictView } from './block-conflict-view.interface.js';

export interface BlockVisitConflicts {
  /** The first visits by start time, up to `BLOCK_CONFLICTS_MAX_ITEMS`. */
  items: BlockConflictView[];
  total: number;
  /** Distinct visits inside the block, up to `BULK_BOOKINGS_MAX`: what the bulk cancellation takes. */
  bookingIds: string[];
}

import { LineTiming } from '../../calendar/interfaces/line-timing.interface.js';
import { BookingWithItems } from './booking-with-items.interface.js';

/** The services of a booking after an edit adds and removes some (R13). */
export interface BookingComposition {
  /** Kept items, then added ones (ids with NEW_ITEM_ID_PREFIX), in visit order and times. */
  items: BookingWithItems['items'][number][];
  removedIds: string[];
  /** The bundle after the edit: null when one of its services was removed. */
  bundleId: string | null;
  /** A bundle fell apart: its kept services go by regular prices. */
  dissolved: boolean;
  /** Items that need prices: the added ones and the kept services of a dissolved bundle. */
  pricedIds: Set<string>;
  /** Kept items added to the bundle before: separate services of a visit without a bundle now. */
  unbundledIds: string[];
  /** Every item of the result: its service and buffer, null for a custom time line (it keeps its interval). */
  timings: Map<string, LineTiming | null>;
}

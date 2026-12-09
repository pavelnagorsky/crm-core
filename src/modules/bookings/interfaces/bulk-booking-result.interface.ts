import { BulkBookingSkip } from './bulk-booking-skip.interface.js';

export interface BulkBookingResult {
  done: string[];
  skipped: BulkBookingSkip[];
}

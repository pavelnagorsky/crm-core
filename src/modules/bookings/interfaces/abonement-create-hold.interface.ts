import { QuoteContext } from '../../pricing/engine/interfaces/quote-context.interface.js';
import { ScheduledBooking } from './scheduled-booking.interface.js';

/** What a new booking needs to hold its abonement visits under the lock. */
export interface AbonementCreateHold {
  brandId: string;
  clientId: string | null;
  scheduled: ScheduledBooking;
  context: QuoteContext;
  /** Checks the items priced again (the total the client agreed to); throws to refuse. */
  onRepriced: (scheduled: ScheduledBooking) => void;
}


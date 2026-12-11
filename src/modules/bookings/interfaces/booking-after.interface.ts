import { BookingBefore } from './booking-before.interface.js';

/**
 * The booking right after the action, in its domain event: what the person who did it saw at that
 * moment. A subscriber never decides the current state by it; that comes from the database.
 */
export interface BookingAfter extends BookingBefore {
  /** Services total (customPrice ?? chargedPrice), decimal string. */
  servicesTotal: string;
}

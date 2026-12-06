import { ResolvedBookingItem } from './resolved-booking-item.interface.js';
import { ScheduledBooking } from './scheduled-booking.interface.js';

/** The team of a new visit as its transaction holds it: maybe picked again, maybe repriced. */
export interface HeldVisitTeam {
  scheduled: ScheduledBooking;
  /** The items to store: the team's, priced again when an abonement visit was taken. */
  items: ResolvedBookingItem[];
}

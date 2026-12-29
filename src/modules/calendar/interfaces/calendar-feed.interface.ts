import { CalendarBookingView } from './calendar-booking-view.interface.js';
import { CalendarSessionView } from './calendar-session-view.interface.js';

/** What the calendar view shows besides its own blocks. */
export interface CalendarFeed {
  bookings: CalendarBookingView[];
  sessions: CalendarSessionView[];
  /** Who reads: their own blocks are marked `createdByMe`. */
  viewerUserId?: string;
}

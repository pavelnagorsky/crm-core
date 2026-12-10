import { Location } from '@prisma/client';
import { BookingWithItems } from './booking-with-items.interface.js';

/** A move of a booking planned before its transaction (BookingRescheduleService.planMove). */
export interface BookingMove {
  location: Location;
  startAt: Date;
  /** The items at their new staff and time. */
  items: BookingWithItems['items'];
  /** Staff set the end (endAt): booked over the schedule, no staff or slot checks. */
  manualInterval: boolean;
  /** The client moves the booking from its link: re-checked under the booking lock. */
  clientInitiated: boolean;
  /** Items the edit removes (R13): deleted under the slot locks, before the checks. */
  removedIds: string[];
}

import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { BotPlace } from './bot-place.interface.js';

/** A booking of the person in the chat. */
export interface OwnVisit {
  booking: BookingWithItems;
  place: BotPlace;
}

import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { VisitActions } from '../../client-notifications/telegram/interfaces/visit-actions.interface.js';
import { BotPlace } from './bot-place.interface.js';

/** A booking of the person in the chat. */
export interface OwnVisit extends VisitActions {
  booking: BookingWithItems;
  place: BotPlace;
}

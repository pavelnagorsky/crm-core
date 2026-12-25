import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffBookingCardState } from '../enums/staff-booking-card-state.enum.js';

/** What a card of a booking says about its current state. */
export interface StaffBookingCardView {
  state: StaffBookingCardState;
  text: TelegramCardText;
  /** Who answered the request, to name them on the card. */
  answered: boolean;
}

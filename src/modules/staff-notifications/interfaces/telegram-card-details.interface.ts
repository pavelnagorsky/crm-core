import { TelegramCardDetailsBooking } from './telegram-card-details-booking.interface.js';

/** What the bot needs to act from a card (docs/telegram-bot-api.md, `CardDetails`). */
export interface TelegramCardDetails {
  id: string;
  brandId: string;
  location: {
    id: string;
    name: string;
    timezone: string;
    today: string;
  } | null;
  url: string | null;
  booking: TelegramCardDetailsBooking | null;
  /** The master whose day the booking was opened from. */
  fromStaffId: string | null;
}

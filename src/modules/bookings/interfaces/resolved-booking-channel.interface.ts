import { BookingChannel } from '../enums/booking-channel.enum.js';

/** The channel of a new booking and the published page, widget or bot it came through, if any. */
export interface ResolvedBookingChannel {
  channel: BookingChannel;
  bookingPageId: string | null;
  bookingWidgetId: string | null;
  /** The bot of the brand; only with BOT. */
  clientBotId?: string;
}

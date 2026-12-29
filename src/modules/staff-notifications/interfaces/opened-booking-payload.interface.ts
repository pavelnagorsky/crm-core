/** TelegramCard.payload of a booking the person opened. */
export interface OpenedBookingPayload {
  /** The client card it was opened from. */
  clientId: string | null;
  /** The master whose day it was opened from. */
  staffId: string | null;
}

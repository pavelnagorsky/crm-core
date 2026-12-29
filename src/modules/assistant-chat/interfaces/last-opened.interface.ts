/** The last screen of the bot that shows a booking, a client or a day. */
export interface LastOpened {
  at: Date;
  brandId: string | null;
  locationId: string | null;
  bookingId: string | null;
  clientId: string | null;
  /** YYYY-MM-DD */
  day: string | null;
}

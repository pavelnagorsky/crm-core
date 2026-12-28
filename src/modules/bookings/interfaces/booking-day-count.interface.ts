export interface BookingDayCount {
  brandId: string;
  /** `yyyy-MM-dd` in the location time zone. */
  day: string;
  bookings: number;
  /** Of them booked by the client: the page, the widget or the bot. */
  online: number;
}

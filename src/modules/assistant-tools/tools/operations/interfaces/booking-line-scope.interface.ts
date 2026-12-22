/** Where and when a booking line is worded: the location zone and currency, and whether it starts with the day. */
export interface BookingLineScope {
  timezone: string;
  currency: string;
  now: Date;
  /** Lists over several days start the line with the day. */
  withDay: boolean;
  /** Status words by status: `assistantBookingStatus` of the locale. */
  statuses: Record<string, string>;
}

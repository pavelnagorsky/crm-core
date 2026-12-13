/** What decides whether one mailing message goes out or is skipped. */
export interface MailingSkipCheck {
  optedOut: boolean;
  banned: boolean;
  /** A scenario message only: a PENDING or CONFIRMED booking ahead. */
  futureBooking: boolean;
  /** The brand wrote to the client within its frequency. */
  recentlyMessaged: boolean;
  smsReady: boolean;
  bookingPage: boolean;
}

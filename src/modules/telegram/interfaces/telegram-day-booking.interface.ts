/** One row of a day in the bot. */
export interface TelegramDayBooking {
  /** The same for every master of one visit. */
  visit: string;
  /** «14:00», location time. */
  time: string;
  /** The client, or the name of a group class. */
  title: string;
  /** The service, or «6 из 10 мест». */
  note: string;
  /** A request without an answer. */
  waiting: boolean;
  past: boolean;
}

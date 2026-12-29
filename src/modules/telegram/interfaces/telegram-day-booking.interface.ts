/** One row of a day in the bot. */
export interface TelegramDayBooking {
  /** The same for every master of one visit. */
  visit: string;
  /** «14:00», location time. */
  time: string;
  /** «15:30», location time. */
  endTime: string;
  /** A group class: `visit` is the class, there is no booking to open. */
  group: boolean;
  /** The client, or the name of a group class. */
  title: string;
  /** The service, or «6 из 10 мест». */
  note: string;
  /** A request without an answer. */
  waiting: boolean;
  past: boolean;
}

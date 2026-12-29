/** A visit or a group class in the day of one person or place. */
export interface DayBoardBooking {
  /** One visit to several masters is in the day of each of them. */
  visit: string;
  /** «14:00», location time. */
  time: string;
  /** «15:30», location time. */
  endTime: string;
  /** A group class: `visit` is the class, not a booking. */
  group: boolean;
  /** «Анна К.», or the name of a group class. */
  title: string;
  /** The service, or «6 из 10 мест». */
  note: string;
  /** A request without an answer that can still be answered. */
  waiting: boolean;
  /** The client did not come. */
  noShow: boolean;
  past: boolean;
}

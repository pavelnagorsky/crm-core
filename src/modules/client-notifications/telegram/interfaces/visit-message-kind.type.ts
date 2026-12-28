import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';

/** Messages about a series of group sessions; no booking behind them. */
export type SeriesMessageKind =
  | BookingMessageKind.SERIES_ENROLLED
  | BookingMessageKind.SERIES_CHANGED
  | BookingMessageKind.SERIES_ENDED
  | BookingMessageKind.SERIES_LEFT;

/** Messages about one visit. */
export type VisitMessageKind = Exclude<BookingMessageKind, SeriesMessageKind>;

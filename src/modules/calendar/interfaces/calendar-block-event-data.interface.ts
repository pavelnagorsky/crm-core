/**
 * What a calendar block event carries. `staffId` is the master the block belongs to, null for the
 * whole location. `occurrenceDate` is set when only one repeat of a repeating block changed.
 * `startAt` and `endAt` are the instants of the block or of that repeat; `repeating` - the fact is about a whole series.
 */
export interface CalendarBlockEventData {
  eventId: string;
  staffId: string | null;
  occurrenceDate: string | null;
  startAt: string;
  endAt: string;
  repeating: boolean;
}

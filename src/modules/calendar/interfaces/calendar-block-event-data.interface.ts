/**
 * What a calendar block event carries. `staffId` is the master the block belongs to, null for the
 * whole location. `occurrenceDate` is set when only one repeat of a repeating block changed.
 */
export interface CalendarBlockEventData {
  eventId: string;
  staffId: string | null;
  occurrenceDate: string | null;
}

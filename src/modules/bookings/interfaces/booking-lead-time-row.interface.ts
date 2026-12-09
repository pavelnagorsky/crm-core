export interface BookingLeadTimeRow {
  /** Calendar days from the booking to the visit, 0 for the same day or later, capped at 8. */
  days: number;
  count: number;
  cancelled: number;
  /** Sum of the real days (not capped), for the average. */
  totalDays: number;
}

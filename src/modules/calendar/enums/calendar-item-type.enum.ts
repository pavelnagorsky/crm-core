/**
 * Kind of a calendar view card. BLOCK and INTEGRATION come from calendar events, BOOKING from
 * a visit (its booking items; visits have no calendar event).
 */
export enum CalendarItemType {
  BLOCK = 'BLOCK',
  BOOKING = 'BOOKING',
  INTEGRATION = 'INTEGRATION',
}

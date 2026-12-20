/**
 * Kind of a calendar view card. BLOCK and INTEGRATION come from calendar events, BOOKING from
 * a visit (its booking items; visits have no calendar event), GROUP_SESSION from a class.
 */
export enum CalendarItemType {
  BLOCK = 'BLOCK',
  BOOKING = 'BOOKING',
  GROUP_SESSION = 'GROUP_SESSION',
  INTEGRATION = 'INTEGRATION',
}

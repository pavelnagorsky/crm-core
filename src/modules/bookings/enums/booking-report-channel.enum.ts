/** Where a booking came from, as the bookings report counts it. */
export enum BookingReportChannel {
  PUBLIC_PAGE = 'PUBLIC_PAGE',
  WIDGET = 'WIDGET',
  BOT = 'BOT',
  /** Made in the cabinet by someone who is not a master of the visit. */
  ADMIN = 'ADMIN',
  /** Made in the cabinet by a master of the visit. */
  STAFF = 'STAFF',
}

/** How the client changes a booking that is still ahead. */
export enum ClientChangeWay {
  SELF = 'SELF',
  /** Too late, or the location changes bookings only itself: the client asks its people. */
  ASK = 'ASK',
}

/** Why a client cannot move or cancel a booking in the bot. */
export enum ChangeRefusal {
  /** It has begun or is cancelled. */
  OVER = 'OVER',
  /** The salon changes bookings itself. */
  SALON_ONLY = 'SALON_ONLY',
  /** Too little time is left. */
  LATE = 'LATE',
}

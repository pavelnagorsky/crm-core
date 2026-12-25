/** Where the booking of a card stands now. */
export enum StaffBookingCardState {
  /** Waits for an answer. */
  WAITING = 'WAITING',
  /** Nobody answered before its time. */
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
  ACTIVE = 'ACTIVE',
}

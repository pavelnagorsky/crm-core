export interface BookingCancelledPayload {
  cancelledBy: string;
  /** Who decided to cancel; absent in entries written before it was recorded. */
  initiator?: string;
  reason?: string;
}

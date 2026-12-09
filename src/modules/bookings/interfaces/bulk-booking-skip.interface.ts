export interface BulkBookingSkip {
  id: string;
  /** ErrorCode of the refusal, or NOT_FOUND / FORBIDDEN. */
  reason: string;
}

/** What the status email says beyond the booking itself. */
export interface BookingStatusEmailDetails {
  cancellationReason?: string | null;
  /** For a move: the start before it. */
  previousStartAt?: Date | null;
  /** For a move: the services total before it, a decimal string; the email shows the new one if it differs. */
  previousServicesTotal?: string | null;
}

/** Mailings consent of the booking client; null in the view when the booking has no client. */
export interface ClientBookingMailings {
  available: boolean;
  optedOut: boolean;
}

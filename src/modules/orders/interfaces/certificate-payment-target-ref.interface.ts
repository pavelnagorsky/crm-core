/** An order or a booking of the location; the booking wins when both are given. */
export interface CertificatePaymentTargetRef {
  orderId?: string | null;
  bookingId?: string | null;
}

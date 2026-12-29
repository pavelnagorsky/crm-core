export interface PaymentTerm {
  startsAt: Date;
  /** Exclusive. */
  endsAt: Date;
}

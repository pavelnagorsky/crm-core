/** Why the work of a business is stopped. */
export enum BrandClosedReason {
  /** The owner can pay. */
  UNPAID = 'UNPAID',
  /** Paid, waits for a confirmation. */
  PAYMENT_PENDING = 'PAYMENT_PENDING',
  /** Suspended by Klendo: a payment does not help. */
  SUPPORT = 'SUPPORT',
}

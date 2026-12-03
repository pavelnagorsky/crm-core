import { Prisma } from '@prisma/client';

/** A certificate part of a payment to check before it is written. */
export interface CertificateRedeemCheck {
  /** Brand of the order. */
  brandId: string;
  /** Location of the order. */
  locationId: string;
  /** Day of the payment "YYYY-MM-DD" in the account zone (`certificateToday(occurredAt, timezone)`). */
  payDay: string;
  amount: Prisma.Decimal;
}

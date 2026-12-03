import { Prisma } from '@prisma/client';

/** What was paid by certificates at a location in a period, whoever sold them. */
export interface CertificateRedeemedHere {
  amount: Prisma.Decimal;
  /** Certificate payments of the period that were not cancelled. */
  paymentsCount: number;
}

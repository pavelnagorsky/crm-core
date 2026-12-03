import { Prisma } from '@prisma/client';

/** One certificate of a payment: what it pays, positive. */
export interface CertificatePart {
  accountId: string;
  amount: Prisma.Decimal;
}

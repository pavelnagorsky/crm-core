import { Prisma } from '@prisma/client';

/** A certificate of a payment with what it may be spent on. */
export interface CertificateScopePart {
  accountId: string;
  amount: Prisma.Decimal;
  forServices: boolean;
  forProducts: boolean;
}

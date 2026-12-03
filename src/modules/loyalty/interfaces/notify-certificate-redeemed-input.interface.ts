import { Prisma } from '@prisma/client';

/** What payments tells loyalty after the commit of a payment that spent a certificate. */
export interface NotifyCertificateRedeemedInput {
  accountId: string;
  /** What this payment took from the certificate. */
  amount: Prisma.Decimal | string;
  locationId: string;
  paymentOperationId: string;
}

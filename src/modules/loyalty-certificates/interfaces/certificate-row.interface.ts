import { Prisma } from '@prisma/client';
import { CERTIFICATE_ROW_INCLUDE } from '../constants/certificate-row.include.js';

/** An account with its client, sale location and location snapshot. */
export type CertificateRow = Prisma.LoyaltyAccountGetPayload<{
  include: typeof CERTIFICATE_ROW_INCLUDE;
}>;

import { Prisma } from '@prisma/client';
import { CERTIFICATE_DETAIL_INCLUDE } from '../constants/certificate-row.include.js';

/** A certificate row with its template, sale order and seller. */
export type CertificateDetailRow = Prisma.LoyaltyAccountGetPayload<{
  include: typeof CERTIFICATE_DETAIL_INCLUDE;
}>;

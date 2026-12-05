import { Prisma } from '@prisma/client';
import { Sold } from '../../loyalty/interfaces/sold.interface.js';
import { CERTIFICATE_DETAIL_INCLUDE } from '../constants/certificate-row.include.js';

/** A certificate row with its template, sale order and seller. Sale columns narrowed (`soldAccount`). */
export type CertificateDetailRow = Sold<
  Prisma.LoyaltyAccountGetPayload<{
    include: typeof CERTIFICATE_DETAIL_INCLUDE;
  }>
>;

import { Prisma } from '@prisma/client';
import { Sold } from '../../loyalty/interfaces/sold.interface.js';
import { CERTIFICATE_ROW_INCLUDE } from '../constants/certificate-row.include.js';

/** An account with its client, sale location and location snapshot. Sale columns narrowed (`soldAccount`). */
export type CertificateRow = Sold<
  Prisma.LoyaltyAccountGetPayload<{
    include: typeof CERTIFICATE_ROW_INCLUDE;
  }>
>;

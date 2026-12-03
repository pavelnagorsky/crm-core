import { Prisma } from '@prisma/client';
import { CertificateRevenuePart } from '../enums/certificate-revenue-part.enum.js';

/** An unsigned sum of one part, optionally of one bucket. */
export interface CertificateRevenuePartRow {
  part: CertificateRevenuePart;
  amount: Prisma.Decimal;
}

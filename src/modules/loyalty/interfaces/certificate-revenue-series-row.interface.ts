import { Prisma } from '@prisma/client';

/** The certificate adjustment of dashboard revenue in one bucket; negative when redemptions exceed sales. */
export interface CertificateRevenueSeriesRow {
  bucket: Date;
  revenue: Prisma.Decimal;
}

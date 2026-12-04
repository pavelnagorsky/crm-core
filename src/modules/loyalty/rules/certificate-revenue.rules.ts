import { Prisma } from '@prisma/client';
import { CertificateRevenuePart } from '../enums/certificate-revenue-part.enum.js';
import { CertificateRevenuePartRow } from '../interfaces/certificate-revenue-part-row.interface.js';

const ZERO = new Prisma.Decimal(0);

/**
 * The certificate adjustment of dashboard revenue: certificates sold, minus what was paid by
 * certificates (net), minus the money paid back at a void (`refundAmount` of the VOID line,
 * with payment tracking on or off). A certificate is revenue on the
 * sale day (plan 4.5); paying with it adds nothing a second time.
 */
export function certificateRevenue(
  rows: readonly CertificateRevenuePartRow[],
): Prisma.Decimal {
  return rows.reduce(
    (sum, row) =>
      row.part === CertificateRevenuePart.SALE
        ? sum.plus(row.amount)
        : sum.minus(row.amount),
    ZERO,
  );
}

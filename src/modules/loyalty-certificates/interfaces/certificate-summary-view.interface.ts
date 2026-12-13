import { Prisma } from '@prisma/client';

/** An amount and how many things it is made of. */
export interface CertificateSummaryTotal {
  amount: Prisma.Decimal;
  count: number;
}

/** The four cards of the «Сертификаты» tab. */
export interface CertificateSummaryView {
  currency: string;
  outstanding: CertificateSummaryTotal;
  sold: CertificateSummaryTotal;
  /** Money paid back at the voids of the period; count is the voided certificates. */
  refunded: CertificateSummaryTotal;
  redeemed: CertificateSummaryTotal;
  expired: CertificateSummaryTotal;
}

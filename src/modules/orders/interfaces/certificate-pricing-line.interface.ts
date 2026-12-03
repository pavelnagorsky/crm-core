import { Prisma } from '@prisma/client';

/** A certificate of a priced sale: its nominal is its price. */
export interface CertificatePricingLine {
  templateId: string;
  title: string;
  amount: Prisma.Decimal;
  sellerStaffId: string | null;
}

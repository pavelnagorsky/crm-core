import { Prisma } from '@prisma/client';

/** Balance of the certificates sold at a location over a period (docs/loyalty-stage1-api.md, section 10). */
export interface CertificateMovement {
  opening: Prisma.Decimal;
  sold: Prisma.Decimal;
  redeemed: Prisma.Decimal;
  expired: Prisma.Decimal;
  voided: Prisma.Decimal;
  closing: Prisma.Decimal;
}

import { Prisma } from '@prisma/client';

/** The last full month of the setup hints. */
export interface BonusPreviewMonth {
  /** `YYYY-MM` in the brand zone. */
  month: string;
  visitsCount: number;
  servicesAmount: Prisma.Decimal;
  productsAmount: Prisma.Decimal;
  prepaidAmount: Prisma.Decimal;
  newClientsCount: number;
}

import { Prisma } from '@prisma/client';
import { BonusPreviewMonth } from './bonus-preview-month.interface.js';

/** Raw numbers of the setup hints (docs/loyalty-stage2-api.md, section 2a). */
export interface BonusPreviewStats {
  currency: string;
  averageCheck: Prisma.Decimal | null;
  servicesShare: number | null;
  productsShare: number | null;
  lastMonth: BonusPreviewMonth | null;
}

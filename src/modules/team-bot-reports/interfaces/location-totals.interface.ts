import { Prisma } from '@prisma/client';
import { LoadAmount } from '../../occupancy/interfaces/load-amount.interface.js';

/** The numbers of one location, or of several with one currency. */
export interface LocationTotals {
  currency: string;
  revenue: Prisma.Decimal;
  visits: number;
  newClients: number;
  cancelled: number;
  noShow: number;
  load: LoadAmount;
  /** Null: nothing to compare with. */
  before: { revenue: Prisma.Decimal; visits: number } | null;
}

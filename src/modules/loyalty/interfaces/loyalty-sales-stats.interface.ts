import { Prisma } from '@prisma/client';

/** What was sold at a location in a period and what is still unused (docs/ux-redesign-plan, A20). */
export interface LoyaltySalesStats {
  certificates: {
    soldCount: number;
    soldAmount: Prisma.Decimal;
    /** The nominal sold most often; null without sales. */
    popularNominal: { amount: Prisma.Decimal; count: number } | null;
  };
  abonements: {
    soldCount: number;
    soldAmount: Prisma.Decimal;
    /** The template sold most often; null without sales. */
    popularTemplate: { name: string; count: number } | null;
    /** Visits left on the active abonements sold at the location, now. */
    visitsLeft: Prisma.Decimal;
    clientsWithVisitsLeft: number;
  };
}

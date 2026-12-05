import { Prisma } from '@prisma/client';

/** The four cards of the «Абонементы» tab, all as of now. */
export interface AbonementSummaryView {
  currency: string;
  outstanding: { visits: number; value: Prisma.Decimal };
  active: { count: number; notStarted: number };
  frozen: { count: number };
  expiringThisMonth: { visits: number; clients: number };
}

import { Prisma } from '@prisma/client';

/** Σ spendAmount of the active purchases of a client in a window. */
export interface ClientSpend {
  clientId: string;
  spend: Prisma.Decimal;
}

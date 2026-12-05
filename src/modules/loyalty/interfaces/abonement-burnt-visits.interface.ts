import { Prisma } from '@prisma/client';

/** What EXPIRE lines of one counter wrote off since the last extension, both positive. */
export interface AbonementBurntVisits {
  counterId: string;
  visits: number;
  value: Prisma.Decimal;
}

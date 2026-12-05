import { Prisma } from '@prisma/client';

/** The abonement that pays for a service line, ready to store and show. */
export interface ServiceLineAbonement {
  accountId: string;
  counterId: string;
  name: string;
  visitPrice: Prisma.Decimal;
  /** Free visits of the counter after this line. */
  remaining: number;
  total: number;
  /** YYYY-MM-DD; null while the term has not started. */
  validUntil: string | null;
}

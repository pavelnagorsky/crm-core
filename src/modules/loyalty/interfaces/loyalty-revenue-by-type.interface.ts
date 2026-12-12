import { Prisma } from '@prisma/client';

/**
 * The loyalty adjustment of the revenue and the sales it is made of. `certificates` and
 * `abonements` are sold minus the money paid back at a void; `adjustment` also takes off what was
 * paid by certificates, so adjustment = certificates + abonements - paid by certificates.
 */
export interface LoyaltyRevenueByType {
  adjustment: Prisma.Decimal;
  certificates: Prisma.Decimal;
  abonements: Prisma.Decimal;
}

import { Prisma } from '@prisma/client';

/**
 * Money paid back at the voids of a period. `closed` is the part that closed the balance: at most
 * what each account had left (an abonement may be refunded more than its value left); `money` is
 * all of it, as it left the cash desk.
 */
export interface VoidRefunds {
  closed: Prisma.Decimal;
  money: Prisma.Decimal;
}

import { Prisma } from '@prisma/client';

/** What «Оплатить с автопродлением» promises: the next charge. */
export interface RenewalQuote {
  amount: Prisma.Decimal;
  currency: string;
  chargeAt: Date;
}

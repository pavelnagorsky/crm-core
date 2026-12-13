import { Prisma } from '@prisma/client';

/** Balance of the certificates sold at a location over a period (docs/loyalty-stage1-api.md, section 10). */
export interface CertificateMovement {
  opening: Prisma.Decimal;
  sold: Prisma.Decimal;
  redeemed: Prisma.Decimal;
  expired: Prisma.Decimal;
  /** Left with the salon at a void: the voided balance minus the part paid back. */
  voided: Prisma.Decimal;
  /** Paid back at a void, the part that closed the balance (`VoidRefunds.closed`). */
  refunded: Prisma.Decimal;
  /** Paid back at a void, all of it (`VoidRefunds.money`). */
  refundedMoney: Prisma.Decimal;
  closing: Prisma.Decimal;
}

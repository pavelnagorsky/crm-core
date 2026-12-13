import { Prisma } from '@prisma/client';

/** The report of a scenario or a one-off mailing (docs/mailings-plan.md, section 13.2). */
export interface MailingStats {
  sent: number;
  delivered: number;
  booked: number;
  upcoming: number;
  revenue: Prisma.Decimal;
  skipped: number;
}

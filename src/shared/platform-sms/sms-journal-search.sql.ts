import { Prisma } from '@prisma/client';
import { SmsJournalScope } from './sms-journal-scope.interface.js';

/** The conditions both tables of messages share: `s` is the message, `l` its location. */
export function smsJournalSearchSql({
  from,
  to,
  match,
}: SmsJournalScope): Prisma.Sql {
  const period = Prisma.sql`s."createdAt" >= ${from} AND s."createdAt" <= ${to}`;
  if (!match) return period;
  return Prisma.sql`${period} AND (l."brandId" = ANY(${match.brandIds}::text[])
    OR s."phone" LIKE ANY(${match.phoneEnds.map((digits) => `%${digits}`)}::text[]))`;
}

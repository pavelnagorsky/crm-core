import { Prisma } from '@prisma/client';
import { SmsJournalScope } from './sms-journal-scope.interface.js';

/**
 * The conditions both tables of messages share: `s` is the message, `l` its location. `period` is by the moment the
 * journal shows, which the tables keep differently.
 */
export function smsJournalSearchSql(
  { match }: SmsJournalScope,
  period: Prisma.Sql,
): Prisma.Sql {
  if (!match) return period;
  return Prisma.sql`${period} AND (l."brandId" = ANY(${match.brandIds}::text[])
    OR s."phone" LIKE ANY(${match.phoneEnds.map((digits) => `%${digits}`)}::text[]))`;
}

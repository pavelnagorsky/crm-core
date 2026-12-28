import { Prisma } from '@prisma/client';
import { SmsJournalScope } from '../../../shared/platform-sms/sms-journal-scope.interface.js';
import { smsJournalSearchSql } from '../../../shared/platform-sms/sms-journal-search.sql.js';

/** Messages of businesses for the admin panel. The text and the name of the client belong to the business and stay out. */
export function salonSmsJournalSql(scope: SmsJournalScope): Prisma.Sql {
  const { from, to } = scope;
  // A message of the night leaves in the morning and belongs to that day; both halves have an index.
  const period = Prisma.sql`(s."sentAt" BETWEEN ${from} AND ${to}
    OR (s."sentAt" IS NULL AND s."createdAt" BETWEEN ${from} AND ${to}))`;
  return Prisma.sql`
    SELECT s."id", l."brandId", s."phone", s."kind"::text AS "kind", s."status"::text AS "status",
      s."errorCode", s."createdAt", s."sentAt"
    FROM "SmsMessage" s
    JOIN "Location" l ON l."id" = s."locationId"
    WHERE ${smsJournalSearchSql(scope, period)}`;
}

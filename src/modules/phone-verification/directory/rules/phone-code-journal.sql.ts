import { Prisma } from '@prisma/client';
import { SmsJournalScope } from '../../../../shared/platform-sms/sms-journal-scope.interface.js';
import { smsJournalSearchSql } from '../../../../shared/platform-sms/sms-journal-search.sql.js';

/** Codes of Klendo in the shape of the messages of businesses. A reserved one is still being sent. */
export function phoneCodeJournalSql(scope: SmsJournalScope): Prisma.Sql {
  const period = Prisma.sql`s."createdAt" BETWEEN ${scope.from} AND ${scope.to}`;
  return Prisma.sql`
    SELECT s."id", l."brandId", s."phone", NULL AS "kind",
      CASE s."status" WHEN 'RESERVED' THEN 'QUEUED' ELSE s."status"::text END AS "status",
      NULL AS "errorCode", s."createdAt",
      CASE WHEN s."status" IN ('SENT', 'UNKNOWN') THEN s."createdAt" END AS "sentAt"
    FROM "PhoneCodeSms" s
    JOIN "Location" l ON l."id" = s."locationId"
    WHERE ${smsJournalSearchSql(scope, period)}`;
}

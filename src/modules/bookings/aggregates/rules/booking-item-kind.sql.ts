import { Prisma, StaffKind } from '@prisma/client';

/**
 * Raw SQL condition on the performer kind of a booking line: `bi."staffKind" = 'PERSON'`. Reports about people
 * (staff analytics, favourite master, «Обслуживал») take PERSON lines only, resource reports RESOURCE lines.
 */
export function bookingItemKindSql(alias: string, kind: StaffKind): Prisma.Sql {
  return Prisma.sql`${Prisma.raw(`${alias}."staffKind"`)} = ${kind}::"StaffKind"`;
}

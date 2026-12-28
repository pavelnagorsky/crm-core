import { Prisma } from '@prisma/client';

/** The `yyyy-MM-dd` day of a UTC `timestamp` column in the given time zone. */
export function localDaySql(column: Prisma.Sql, zone: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`to_char((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM-DD')`;
}

/**
 * The column falls on a day of `from`..`to` (both included) in the zone. The first two bounds are wider than any
 * zone offset and keep an index on the column usable.
 */
export function localDaysSql(
  column: Prisma.Sql,
  zone: Prisma.Sql,
  from: string,
  to: string,
): Prisma.Sql {
  return Prisma.sql`${column} >= ${from}::date - INTERVAL '1 day'
    AND ${column} < ${to}::date + INTERVAL '2 days'
    AND ((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${zone})::date BETWEEN ${from}::date AND ${to}::date`;
}

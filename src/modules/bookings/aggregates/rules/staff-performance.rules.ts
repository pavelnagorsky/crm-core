import { BookingStatus, Prisma } from '@prisma/client';

/**
 * A repeat client of a staff member (R9 of the cabinet redesign): before the period starts the
 * client already had a completed visit with a service of this staff member. `staffId` and
 * `clientId` are the columns of the visit being counted.
 */
export function priorCompletedVisitWithStaffSql(
  periodStart: Date,
  staffId: Prisma.Sql,
  clientId: Prisma.Sql,
): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1
    FROM "BookingItem" pi
    JOIN "Booking" pb ON pb."id" = pi."bookingId"
    WHERE pi."staffId" = ${staffId}
      AND pb."clientId" = ${clientId}
      AND pb."status"::text = ${BookingStatus.COMPLETED}
      AND pb."deletedAt" IS NULL
      AND pb."startAt" < ${periodStart}::timestamptz AT TIME ZONE 'UTC'
  )`;
}

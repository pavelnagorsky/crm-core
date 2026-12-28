import { BookingChannel, Prisma } from '@prisma/client';

/**
 * `"Booking" b` is a participant row the system made: the nightly series fill books permanent members months ahead, so
 * its creation says nothing about anyone working in the product.
 */
export const SYSTEM_MADE_SQL = Prisma.sql`(b."groupSessionId" IS NOT NULL
  AND b."channel"::text = ${BookingChannel.MANUAL}
  AND b."createdByUserId" IS NULL
  AND b."createdByStaffId" IS NULL)`;

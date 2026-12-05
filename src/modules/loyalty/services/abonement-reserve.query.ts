import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AbonementHeldItem } from '../interfaces/abonement-held-item.interface.js';
import { AbonementReserve } from '../interfaces/abonement-reserve.interface.js';
import { AbonementsForOptions } from '../interfaces/abonements-for-options.interface.js';

/**
 * The one reserve of abonements (docs/loyalty-stage3-api.md, section 5, «Резерв»): the visits
 * held by booking items on an abonement counter, across all locations of the brand. Pricing
 * coverage, the cabinet, the hourly job, write-off and the online booking all read it here.
 *
 * An item holds a visit when its booking:
 * - is not deleted and not CANCELLED;
 * - is not the excluded booking (the one being priced or edited);
 * - is not a NO_SHOW that does not write off: the decision row (`AbonementNoShow.writesOff`)
 *   when it is there, otherwise the brand setting the first sync will write it by;
 * - has no net VISIT on the item: VISIT minus VISIT_REVERSAL lines, so a completed visit not
 *   written off yet, or a visit given back, holds again.
 *
 * Known exception to domain ownership, to be moved behind a bookings facade later: the query
 * reads `Booking`, `BookingItem` and `Location` (and the brand setting) directly.
 */
@Injectable()
export class AbonementReserveQuery {
  constructor(private readonly db: DatabaseService) {}

  /** The reserve of these abonements. */
  async reserve(
    accountIds: readonly string[],
    options: AbonementsForOptions = {},
  ): Promise<AbonementReserve> {
    const held = await this.held(accountIds, options);
    const byCounter = new Map<string, number>();
    for (const item of held)
      byCounter.set(item.counterId, (byCounter.get(item.counterId) ?? 0) + 1);
    return { held, byCounter };
  }

  private async held(
    accountIds: readonly string[],
    { excludeBookingId, tx }: AbonementsForOptions,
  ): Promise<AbonementHeldItem[]> {
    const ids = [...new Set(accountIds)];
    if (!ids.length) return [];
    const db = tx ?? this.db;
    const excluded = excludeBookingId
      ? Prisma.sql`AND b."id" <> ${excludeBookingId}`
      : Prisma.empty;
    return db.$queryRaw<AbonementHeldItem[]>`
      SELECT bi."id" AS "bookingItemId",
             bi."bookingId",
             bi."abonementAccountId" AS "accountId",
             bi."abonementCounterId" AS "counterId",
             bi."startAt",
             b."status",
             bi."serviceTitle",
             bi."staffName",
             l."name" AS "locationName"
      FROM "BookingItem" bi
      JOIN "Booking" b ON b."id" = bi."bookingId"
      JOIN "Location" l ON l."id" = bi."locationId"
      JOIN "LoyaltyAccount" a ON a."id" = bi."abonementAccountId"
      JOIN "Brand" br ON br."id" = a."brandId"
      LEFT JOIN "AbonementNoShow" n ON n."bookingItemId" = bi."id"
      WHERE bi."abonementAccountId" IN (${Prisma.join(ids)})
        AND bi."abonementCounterId" IS NOT NULL
        AND b."deletedAt" IS NULL
        AND b."status" <> 'CANCELLED'
        ${excluded}
        AND (b."status" <> 'NO_SHOW'
             OR COALESCE(n."writesOff", br."abonementNoShowWritesOff"))
        AND COALESCE((
          SELECT SUM(CASE e."kind" WHEN 'VISIT' THEN 1 ELSE -1 END)
          FROM "LoyaltyEntry" e
          WHERE e."bookingItemId" = bi."id"
            AND e."kind" IN ('VISIT', 'VISIT_REVERSAL')
        ), 0) <= 0
      ORDER BY bi."startAt", bi."id"`;
  }
}

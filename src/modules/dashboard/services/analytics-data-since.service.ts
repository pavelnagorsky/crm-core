import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LocationService } from '../../location/services/location.service.js';

/**
 * Where the history of the locations starts in Klendo (docs/new-salon-analytics-plan.md in
 * crm-frontend): the earliest booking (by its visit or its creation, whichever is first, so a
 * booking made today for next week counts today) or sale. Imported clients bring no history.
 */
@Injectable()
export class AnalyticsDataSinceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
  ) {}

  /** The first day with data at the location, YYYY-MM-DD in its zone, or null. */
  async firstDay(locationId: string): Promise<string | null> {
    const [{ timezone }, first] = await Promise.all([
      this.locations.getLocale(locationId),
      this.firstActivity([locationId]),
    ]);
    return first ? TimeUtils.zonedDateStr(first, timezone) : null;
  }

  /** The first instant with data, or null when the locations have none. */
  async firstActivity(locationIds: readonly string[]): Promise<Date | null> {
    if (!locationIds.length) return null;
    const ids = Prisma.join(locationIds);
    const rows = await this.db.$queryRaw<Array<{ first: Date | null }>>(Prisma.sql`
      SELECT LEAST(
        (SELECT MIN("startAt") FROM "Booking"
          WHERE "locationId" IN (${ids}) AND "deletedAt" IS NULL),
        (SELECT MIN("createdAt") FROM "Booking"
          WHERE "locationId" IN (${ids}) AND "deletedAt" IS NULL),
        (SELECT MIN("occurredAt") FROM "Order" WHERE "locationId" IN (${ids}))
      ) AS first
    `);
    return rows[0]?.first ?? null;
  }
}

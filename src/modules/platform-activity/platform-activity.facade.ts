import { Injectable } from '@nestjs/common';
import {
  PlatformActivityDaily,
  PlatformBusinessState,
  PlatformFeature,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../database/database.service.js';
import { TimeUtils } from '../../shared/time/time.utils.js';
import {
  SUMMARY_WINDOW_DAYS,
  WORKING_MIN_ACTIONS,
  WORKING_MIN_ACTIVE_DAYS,
  WORKING_WINDOW_DAYS,
} from './constants/platform-activity.constants.js';
import { FeatureUse } from './interfaces/feature-use.interface.js';
import { ActivityWeek } from './interfaces/activity-week.interface.js';
import { mondayOf, weeklyActivity } from './rules/activity-days.rules.js';

/** What the admin panel reads about the work of businesses in the product. */
@Injectable()
export class PlatformActivityFacade {
  constructor(private readonly db: DatabaseService) {}

  /** By brand id. A business without a row has not been computed yet: it is not launched. */
  async states(
    brandIds: readonly string[],
  ): Promise<Map<string, PlatformBusinessState>> {
    const rows = await this.db.platformBusinessState.findMany({
      where: { brandId: { in: [...brandIds] } },
    });
    return new Map(rows.map((row) => [row.brandId, row]));
  }

  /** Businesses that were «Работает» on the day `yyyy-MM-dd`. */
  async workingBrandIds(day: string): Promise<string[]> {
    return (await this.workingBrandIdsByDay([day])).get(day)!;
  }

  /** The same for several days in one query; every day has an entry. */
  async workingBrandIdsByDay(
    days: readonly string[],
  ): Promise<Map<string, string[]>> {
    const rows = await this.db.$queryRaw<
      { day: string; brandId: string }[]
    >(Prisma.sql`
      SELECT to_char(d."day", 'YYYY-MM-DD') AS "day", a."brandId"
      FROM (SELECT DISTINCT unnest(${[...days]}::date[]) AS "day") d
      JOIN "PlatformActivityDaily" a
        ON a."day" BETWEEN d."day" - ${WORKING_WINDOW_DAYS - 1}::int AND d."day"
      GROUP BY d."day", a."brandId"
      HAVING count(*) FILTER (WHERE a."bookings" + a."sales" > 0) >= ${WORKING_MIN_ACTIVE_DAYS}
        AND sum(a."bookings" + a."sales") >= ${WORKING_MIN_ACTIONS}`);
    const byDay = new Map<string, string[]>(days.map((day) => [day, []]));
    for (const { day, brandId } of rows) byDay.get(day)!.push(brandId);
    return byDay;
  }

  /** New bookings by brand id over the days `from`..`to`, both included; a business without any is absent. */
  async bookingsByBrand(
    from: string,
    to: string,
  ): Promise<Map<string, number>> {
    const rows = await this.db.platformActivityDaily.groupBy({
      by: ['brandId'],
      where: {
        day: { gte: TimeUtils.dateOnly(from), lte: TimeUtils.dateOnly(to) },
        bookings: { gt: 0 },
      },
      _sum: { bookings: true },
    });
    return new Map(rows.map((row) => [row.brandId, row._sum.bookings ?? 0]));
  }

  /** Who used each feature on the days `from`..`to`, both included; a feature nobody used is absent. */
  async brandIdsByFeature(
    from: string,
    to: string,
  ): Promise<Map<PlatformFeature, string[]>> {
    const rows = await this.db.platformFeatureDaily.groupBy({
      by: ['feature', 'brandId'],
      where: {
        day: { gte: TimeUtils.dateOnly(from), lte: TimeUtils.dateOnly(to) },
        uses: { gt: 0 },
      },
    });
    const byFeature = new Map<PlatformFeature, string[]>();
    for (const { feature, brandId } of rows) {
      const known = byFeature.get(feature);
      if (known) known.push(brandId);
      else byFeature.set(feature, [brandId]);
    }
    return byFeature;
  }

  /** The days with activity from `from` (`yyyy-MM-dd`) on, oldest first. */
  private dailyByBrand(
    brandId: string,
    from: string,
  ): Promise<PlatformActivityDaily[]> {
    return this.db.platformActivityDaily.findMany({
      where: { brandId, day: { gte: TimeUtils.dateOnly(from) } },
      orderBy: { day: 'asc' },
    });
  }

  async weeklyByBrand(
    brandId: string,
    weeks: number,
    now = new Date(),
  ): Promise<ActivityWeek[]> {
    const today = TimeUtils.dateOnlyStr(now);
    const days = await this.dailyByBrand(
      brandId,
      TimeUtils.addDaysStr(mondayOf(today), -7 * (weeks - 1)),
    );
    return weeklyActivity(
      days.map((row) => ({ ...row, day: TimeUtils.dateOnlyStr(row.day) })),
      today,
      weeks,
    );
  }

  /** How often the business used each feature in the last 30 days; unused ones are absent. */
  async recentFeatureUse(
    brandId: string,
    now = new Date(),
  ): Promise<FeatureUse[]> {
    const from = TimeUtils.addDaysStr(
      TimeUtils.dateOnlyStr(now),
      1 - SUMMARY_WINDOW_DAYS,
    );
    const rows = await this.db.platformFeatureDaily.groupBy({
      by: ['feature'],
      where: { brandId, day: { gte: TimeUtils.dateOnly(from) } },
      _sum: { uses: true },
      orderBy: { feature: 'asc' },
    });
    return rows.map(({ feature, _sum }) => ({ feature, uses: _sum.uses ?? 0 }));
  }

  /** New bookings of the 30 days before the last 30: what `bookings30` is compared with. */
  async previousBookings(brandId: string, now = new Date()): Promise<number> {
    const today = TimeUtils.dateOnlyStr(now);
    const day = (offset: number) =>
      TimeUtils.dateOnly(TimeUtils.addDaysStr(today, offset));
    const { _sum } = await this.db.platformActivityDaily.aggregate({
      where: {
        brandId,
        day: {
          gte: day(1 - 2 * SUMMARY_WINDOW_DAYS),
          lt: day(1 - SUMMARY_WINDOW_DAYS),
        },
      },
      _sum: { bookings: true },
    });
    return _sum.bookings ?? 0;
  }
}

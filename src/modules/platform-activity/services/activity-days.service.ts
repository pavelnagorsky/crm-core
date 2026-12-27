import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BookingActivityService } from '../../bookings/aggregates/services/booking-activity.service.js';
import { OrderActivityService } from '../../orders/aggregates/services/order-activity.service.js';
import { BrandActivityDay } from '../interfaces/brand-activity-day.interface.js';

/** Writes `PlatformActivityDaily` for a range of days from the bookings and sales. */
@Injectable()
export class ActivityDaysService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: BookingActivityService,
    private readonly orders: OrderActivityService,
  ) {}

  async refresh(
    from: string,
    to: string,
    brandIds?: readonly string[],
  ): Promise<void> {
    const [bookings, sales] = await Promise.all([
      this.bookings.dailyCounts(from, to, brandIds),
      this.orders.directDailyCounts(from, to, brandIds),
    ]);
    const days = new Map<string, BrandActivityDay>();
    const dayOf = (brandId: string, day: string) => {
      const key = `${brandId} ${day}`;
      const found = days.get(key) ?? {
        brandId,
        day,
        bookings: 0,
        online: 0,
        sales: 0,
      };
      days.set(key, found);
      return found;
    };
    for (const row of bookings)
      Object.assign(dayOf(row.brandId, row.day), {
        bookings: row.bookings,
        online: row.online,
      });
    for (const row of sales) dayOf(row.brandId, row.day).sales = row.sales;
    await this.replace(from, to, [...days.values()], brandIds);
  }

  /** Days of the range that have no activity any more are removed. */
  private async replace(
    from: string,
    to: string,
    days: readonly BrandActivityDay[],
    brandIds?: readonly string[],
  ): Promise<void> {
    const ids = days.map((day) => day.brandId);
    const dates = days.map((day) => day.day);
    const scope = brandIds
      ? Prisma.sql`AND "brandId" = ANY(${[...brandIds]}::text[])`
      : Prisma.empty;
    await this.db.$transaction([
      this.db.$executeRaw(Prisma.sql`
        DELETE FROM "PlatformActivityDaily"
        WHERE "day" BETWEEN ${from}::date AND ${to}::date ${scope}
          AND ("brandId", "day") NOT IN (SELECT * FROM unnest(${ids}::text[], ${dates}::date[]))`),
      this.db.$executeRaw(Prisma.sql`
        INSERT INTO "PlatformActivityDaily" ("brandId", "day", "bookings", "online", "sales")
        SELECT * FROM unnest(
          ${ids}::text[], ${dates}::date[], ${days.map((day) => day.bookings)}::int[],
          ${days.map((day) => day.online)}::int[], ${days.map((day) => day.sales)}::int[])
        ON CONFLICT ("brandId", "day") DO UPDATE
        SET "bookings" = excluded."bookings", "online" = excluded."online", "sales" = excluded."sales"`),
    ]);
  }
}

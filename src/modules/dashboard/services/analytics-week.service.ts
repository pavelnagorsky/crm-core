import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { allLimited } from '../../../shared/async/all-limited.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OccupancyReadService } from '../../occupancy/services/occupancy-read.service.js';
import { OrdersAggregatesService } from '../../orders/aggregates/services/orders-aggregates.service.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import {
  USUAL_WEEKS,
  WeekDayMoney,
  usualWeek,
  weekDays,
  weekMonday,
} from '../rules/analytics-week.js';
import { AnalyticsDataSinceService } from './analytics-data-since.service.js';

/** Reads in flight at once, as the overview. */
const WEEK_QUERY_CONCURRENCY = 4;

export interface AnalyticsWeek {
  currency: string;
  /** `freeMinutes`: free time of the masters that day from now on; 0 for the days that passed. */
  days: (WeekDayMoney & { freeMinutes: number })[];
  /** The usual week and how many full weeks it averages; null before the first full week. */
  usual: { amount: Prisma.Decimal; weeks: number } | null;
}

/**
 * How the current week goes (the week card of the overview): revenue of the days that passed,
 * services booked for the days ahead, the usual week and the free time left.
 */
@Injectable()
export class AnalyticsWeekService {
  constructor(
    private readonly locations: LocationService,
    private readonly dataSince: AnalyticsDataSinceService,
    private readonly bookings: BookingsAggregatesService,
    private readonly orders: OrdersAggregatesService,
    private readonly loyalty: LoyaltyFacade,
    private readonly occupancy: OccupancyReadService,
  ) {}

  async read(locationId: string, now = new Date()): Promise<AnalyticsWeek> {
    const { timezone, currency } = await this.locations.getLocale(locationId);
    const today = TimeUtils.zonedDateStr(now, timezone);
    const monday = weekMonday(today);
    const sunday = TimeUtils.addDaysStr(monday, 6);
    const start = (day: string) => TimeUtils.zonedDateStart(day, timezone);
    const history = {
      from: start(TimeUtils.addDaysStr(monday, -7 * USUAL_WEEKS)),
      to: start(TimeUtils.addDaysStr(today, 1)),
      granularity: SeriesGranularity.DAY,
      timezone,
    };
    const ahead = {
      from: start(today),
      to: start(TimeUtils.addDaysStr(sunday, 1)),
      granularity: SeriesGranularity.DAY,
      timezone,
    };
    const [completed, products, loyalty, booked, load, first] = await allLimited(
      [
        () =>
          this.bookings.series(
            { locationIds: [locationId], ...history, statuses: [BookingStatus.COMPLETED] },
            false,
          ),
        () => this.orders.productSalesSeries({ locationIds: [locationId], ...history }),
        () => this.loyalty.loyaltyRevenueSeries({ locationId, ...history }),
        () =>
          this.bookings.series(
            {
              locationIds: [locationId],
              ...ahead,
              statuses: [BookingStatus.PENDING, BookingStatus.CONFIRMED],
            },
            false,
          ),
        () => this.occupancy.calendarLoad(locationId, today, sunday, undefined, now, false),
        () => this.dataSince.firstActivity([locationId]),
      ],
      WEEK_QUERY_CONCURRENCY,
    );
    const byDay = (rows: readonly { bucket: Date; revenue: Prisma.Decimal }[][]) => {
      const sums = new Map<string, Prisma.Decimal>();
      for (const row of rows.flat()) {
        const day = TimeUtils.zonedDateStr(row.bucket, timezone);
        sums.set(day, (sums.get(day) ?? MoneyUtils.decimal(0)).plus(row.revenue));
      }
      return sums;
    };
    const earned = byDay([completed, products, loyalty]);
    const free = new Map(load.days.map((day) => [day.date, day.freeMinutesFromNow]));
    return {
      currency,
      days: weekDays(monday, today, earned, byDay([booked])).map((day) => ({
        ...day,
        freeMinutes: free.get(day.date) ?? 0,
      })),
      usual: usualWeek(
        monday,
        earned,
        first ? TimeUtils.zonedDateStr(first, timezone) : null,
      ),
    };
  }
}

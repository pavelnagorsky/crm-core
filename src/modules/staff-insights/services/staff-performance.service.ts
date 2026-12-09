import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrdersAggregatesService } from '../../orders/aggregates/services/orders-aggregates.service.js';
import { StaffPerformance } from '../interfaces/staff-performance.interface.js';
import { StaffPerformancePeriod } from '../interfaces/staff-performance-period.interface.js';
import { StaffPerformanceMetrics } from '../interfaces/staff-performance-metrics.interface.js';
import { StaffPerformanceRange } from '../interfaces/staff-performance-range.interface.js';
import { StaffPerformanceQuery } from '../interfaces/staff-performance-query.interface.js';

/**
 * Staff metrics of the cabinet redesign (R9): revenue, visits, clients and repeat clients.
 * One definition for the staff cards and the staff analytics: visits come from bookings,
 * products the member sold from orders, the sum is made here.
 */
@Injectable()
export class StaffPerformanceService {
  constructor(
    private readonly locations: LocationService,
    private readonly bookings: BookingsAggregatesService,
    private readonly orders: OrdersAggregatesService,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  async get(
    locationId: string,
    query: StaffPerformanceQuery,
  ): Promise<StaffPerformance> {
    const { timezone, currency } = await this.locations.getLocale(locationId);
    const days = TimeUtils.enumerateDates(query.from, query.to).length;
    const current = periodRange(query.from, query.to, timezone);
    const previous = periodRange(
      TimeUtils.addDaysStr(query.from, -days),
      TimeUtils.addDaysStr(query.from, -1),
      timezone,
    );
    const [now, before] = await Promise.all([
      this.period(locationId, current, query.staffIds),
      query.compare
        ? this.period(locationId, previous, query.staffIds)
        : Promise.resolve(null),
    ]);
    const staffIds =
      query.staffIds ?? [...new Set([...now.visits.keys(), ...now.products.keys()])];
    return {
      currency,
      rows: staffIds.map((staffId) => ({
        staffId,
        current: metrics(now, staffId),
        previous: before ? metrics(before, staffId) : null,
      })),
      withoutStaffRevenue: now.withoutStaffRevenue,
    };
  }

  private async period(
    locationId: string,
    range: StaffPerformanceRange,
    staffIds: string[] | undefined,
  ): Promise<StaffPerformancePeriod> {
    const scope = { locationIds: [locationId], ...range };
    const [visits, products, withoutStaffRevenue] = await Promise.all([
      this.bookings.staffPerformance(scope, staffIds),
      this.orders.productSalesByStaff(scope),
      staffIds ? Promise.resolve(null) : this.withoutStaff(locationId, range),
    ]);
    const wanted = staffIds ? new Set(staffIds) : null;
    return {
      visits: new Map(visits.map((row) => [row.staffId, row])),
      products: new Map(
        products
          .filter((row) => !wanted || wanted.has(row.staffId))
          .map((row) => [row.staffId, row]),
      ),
      withoutStaffRevenue:
        withoutStaffRevenue?.minus(
          products.reduce(
            (sum, row) => sum.plus(row.revenue),
            MoneyUtils.decimal(0),
          ),
        ) ?? null,
    };
  }

  /** Products of the location and the loyalty adjustment; the caller takes the sellers out. */
  private async withoutStaff(
    locationId: string,
    range: StaffPerformanceRange,
  ): Promise<Prisma.Decimal> {
    const [products, loyalty] = await Promise.all([
      this.orders.productRevenue({ locationIds: [locationId], ...range }),
      this.loyalty.loyaltyRevenue({ locationId, ...range }),
    ]);
    return products.plus(loyalty);
  }
}

function periodRange(
  from: string,
  to: string,
  timezone: string,
): StaffPerformanceRange {
  return {
    from: TimeUtils.zonedDateStart(from, timezone),
    to: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(to, 1), timezone),
  };
}

function metrics(period: StaffPerformancePeriod, staffId: string): StaffPerformanceMetrics {
  const visits = period.visits.get(staffId);
  const products = period.products.get(staffId);
  const clients = visits?.clients ?? 0;
  const repeatClients = visits?.repeatClients ?? 0;
  return {
    revenue: (visits?.revenue ?? MoneyUtils.decimal(0)).plus(
      products?.revenue ?? 0,
    ),
    visits: visits?.visits ?? 0,
    clients,
    repeatClients,
    repeatClientsPercent:
      clients > 0 ? Math.round((repeatClients / clients) * 100) : 0,
  };
}

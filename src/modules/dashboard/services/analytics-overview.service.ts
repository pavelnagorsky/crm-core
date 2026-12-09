import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { allLimited } from '../../../shared/async/all-limited.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { ClientCohortAggregatesService } from '../../bookings/aggregates/services/client-cohort-aggregates.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OccupancyReadService } from '../../occupancy/services/occupancy-read.service.js';
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { AnalyticsOverviewData } from '../interfaces/analytics-overview-data.interface.js';
import { AnalyticsPeriodData } from '../interfaces/analytics-period-data.interface.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';
import { AnalyticsRevenueService } from './analytics-revenue.service.js';
import { DashboardRangeService } from './dashboard-range.service.js';

/** Overview queries in flight at once: one open tab must not take the whole connection pool. */
const OVERVIEW_QUERY_CONCURRENCY = 4;

interface Window {
  from: Date;
  to: Date;
}

@Injectable()
export class AnalyticsOverviewService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly locations: LocationService,
    private readonly revenue: AnalyticsRevenueService,
    private readonly bookings: BookingsAggregatesService,
    private readonly cohorts: ClientCohortAggregatesService,
    private readonly loyalty: LoyaltyFacade,
    private readonly occupancy: OccupancyReadService,
  ) {}

  async read(
    locationId: string,
    dto: DashboardRangeDto,
  ): Promise<AnalyticsOverviewData> {
    const range = await this.ranges.resolve(locationId, dto);
    const { brandId } = await this.locations.findById(locationId);
    const current = { from: range.from, to: range.to };
    const previous = range.compareWithPrevious
      ? { from: range.previousFrom, to: range.previousTo }
      : undefined;
    const [currentData, previousData, lostRevenue] = await allLimited([
      () => this.period(locationId, brandId, range, current),
      () =>
        previous
          ? this.period(locationId, brandId, range, previous)
          : Promise.resolve(undefined),
      () =>
        this.bookings.lostRevenue({
          locationIds: [locationId],
          ...current,
        }),
    ], OVERVIEW_QUERY_CONCURRENCY);
    return { range, current: currentData, previous: previousData, lostRevenue };
  }

  private async period(
    locationId: string,
    brandId: string,
    range: ResolvedRange,
    window: Window,
  ): Promise<AnalyticsPeriodData> {
    const { granularity, timezone } = range;
    const [revenue, completedSeries, loyaltySeries, occupancy, cohort] =
      await allLimited([
        () =>
          this.revenue.forRange({ locationId, ...window, granularity, timezone }),
        () =>
          this.bookings.series(
            {
              locationIds: [locationId],
              ...window,
              granularity,
              timezone,
              statuses: [BookingStatus.COMPLETED],
            },
            false,
          ),
        () =>
          this.loyalty.loyaltyRevenueSeries({
            locationId,
            ...window,
            granularity,
            timezone,
          }),
        () =>
          this.occupancy.calculateRange(
            locationId,
            TimeUtils.zonedDateStr(window.from, timezone),
            TimeUtils.zonedDateStr(new Date(window.to.getTime() - 1), timezone),
          ),
        () =>
          this.cohorts.clientCohort({
            brandId,
            ...window,
            granularity,
            timezone,
            locationIds: [locationId],
          }),
      ], OVERVIEW_QUERY_CONCURRENCY);
    return { ...window, revenue, completedSeries, loyaltySeries, occupancy, cohort };
  }
}

import { Injectable } from '@nestjs/common';
import { allLimited } from '../../../../shared/async/all-limited.js';
import { BookingTrafficService } from '../../../booking-traffic/services/booking-traffic.service.js';
import { DashboardRangeDto } from '../../../dashboard/dto/dashboard-range.dto.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { AnalyticsRevenueService } from '../../../dashboard/services/analytics-revenue.service.js';
import { DashboardRangeService } from '../../../dashboard/services/dashboard-range.service.js';
import { BookingReportAggregatesService } from '../../aggregates/services/booking-report-aggregates.service.js';
import { BookingsAggregatesService } from '../../aggregates/services/bookings-aggregates.service.js';
import {
  SourcesPeriodData,
  SourcesReportData,
} from '../interfaces/sources-report-data.interface.js';

/** Queries in flight at once: one open tab must not take the whole connection pool. */
const REPORT_QUERY_CONCURRENCY = 4;

interface Window {
  from: Date;
  to: Date;
}

@Injectable()
export class SourcesReportService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly bookings: BookingsAggregatesService,
    private readonly report: BookingReportAggregatesService,
    private readonly traffic: BookingTrafficService,
    private readonly revenue: AnalyticsRevenueService,
  ) {}

  async read(locationId: string, dto: DashboardRangeDto): Promise<SourcesReportData> {
    const range = await this.ranges.resolve(locationId, dto);
    const current = { from: range.from, to: range.to };
    const previous = range.compareWithPrevious
      ? { from: range.previousFrom, to: range.previousTo }
      : undefined;
    const [currentData, previousData] = await allLimited(
      [
        () => this.period(locationId, range, current),
        () =>
          previous
            ? this.period(locationId, range, previous)
            : Promise.resolve(undefined),
      ],
      REPORT_QUERY_CONCURRENCY,
    );
    const funnelStepsSince = await this.traffic.funnelStepsSince(locationId);
    return {
      range,
      current: currentData,
      previous: previousData,
      funnelStepsSince,
    };
  }

  private async period(
    locationId: string,
    range: ResolvedRange,
    window: Window,
  ): Promise<SourcesPeriodData> {
    const aggregate = { locationIds: [locationId], ...window };
    const [traffic, views, online, revenue] = await Promise.all([
      this.bookings.trafficSourceTotals(aggregate),
      this.traffic.trafficBySource(locationId, window.from, window.to),
      this.report.onlineTotals({ ...aggregate, timezone: range.timezone }),
      this.revenue.forRange({
        locationId,
        ...window,
        granularity: range.granularity,
        timezone: range.timezone,
      }),
    ]);
    return { traffic, views, online, revenue: revenue.total };
  }
}

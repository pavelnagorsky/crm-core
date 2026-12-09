import { Injectable } from '@nestjs/common';
import { allLimited } from '../../../../shared/async/all-limited.js';
import { DashboardRangeDto } from '../../../dashboard/dto/dashboard-range.dto.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { DashboardRangeService } from '../../../dashboard/services/dashboard-range.service.js';
import { BookingReportAggregatesService } from '../../aggregates/services/booking-report-aggregates.service.js';
import { BookingsAggregatesService } from '../../aggregates/services/bookings-aggregates.service.js';
import { BookingReportRange } from '../../interfaces/booking-report-range.interface.js';
import {
  BookingsPeriodData,
  BookingsReportData,
} from '../interfaces/bookings-report-data.interface.js';

/** Queries in flight at once: one open tab must not take the whole connection pool. */
const REPORT_QUERY_CONCURRENCY = 4;
const NO_SHOW_CLIENTS_LIMIT = 5;

interface Window {
  from: Date;
  to: Date;
}

@Injectable()
export class BookingsReportService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly bookings: BookingsAggregatesService,
    private readonly report: BookingReportAggregatesService,
  ) {}

  async read(
    locationId: string,
    dto: DashboardRangeDto,
  ): Promise<BookingsReportData> {
    const range = await this.ranges.resolve(locationId, dto);
    const current = { from: range.from, to: range.to };
    const previous = range.compareWithPrevious
      ? { from: range.previousFrom, to: range.previousTo }
      : undefined;
    const reportRange: BookingReportRange = {
      locationIds: [locationId],
      ...current,
      timezone: range.timezone,
    };
    const [
      currentData,
      previousData,
      channels,
      leadTimes,
      cancellations,
      noShowClients,
    ] = await allLimited(
      [
        () => this.period(locationId, range, current),
        () =>
          previous
            ? this.period(locationId, range, previous)
            : Promise.resolve(undefined),
        () => this.report.createdByChannel(reportRange),
        () => this.report.leadTimes(reportRange),
        () => this.report.cancellations(reportRange),
        () => this.report.noShowClients(reportRange, NO_SHOW_CLIENTS_LIMIT),
      ],
      REPORT_QUERY_CONCURRENCY,
    );
    return {
      range,
      current: currentData,
      previous: previousData,
      channels,
      leadTimes,
      cancellations,
      noShowClients,
    };
  }

  private async period(
    locationId: string,
    range: ResolvedRange,
    window: Window,
  ): Promise<BookingsPeriodData> {
    const scope = { locationIds: [locationId], ...window };
    const [snapshot, series, lostRevenue] = await allLimited(
      [
        () => this.bookings.snapshot(scope),
        () =>
          this.bookings.series(
            { ...scope, granularity: range.granularity, timezone: range.timezone },
            true,
          ),
        () => this.bookings.lostRevenue(scope),
      ],
      REPORT_QUERY_CONCURRENCY,
    );
    return { snapshot, series, lostRevenue };
  }
}

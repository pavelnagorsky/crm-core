import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { allLimited } from '../../../shared/async/all-limited.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { ClientReportAggregatesService } from '../../bookings/aggregates/services/client-report-aggregates.service.js';
import { ClientReportRange } from '../../bookings/interfaces/client-report-range.interface.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { DashboardRangeService } from '../../dashboard/services/dashboard-range.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { OccupancyReadService } from '../../occupancy/services/occupancy-read.service.js';
import { OrdersAggregatesService } from '../../orders/aggregates/services/orders-aggregates.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { StaffReportData } from '../interfaces/staff-report-data.interface.js';
import { StaffReportPeriod } from '../interfaces/staff-report-period.interface.js';
import { StaffPerformanceService } from './staff-performance.service.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';

/** Queries in flight at once: one open tab must not take the whole connection pool. */
const REPORT_QUERY_CONCURRENCY = 4;

interface Window {
  from: Date;
  to: Date;
}

@Injectable()
export class StaffReportService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly locations: LocationService,
    private readonly performance: StaffPerformanceService,
    private readonly bookings: BookingsAggregatesService,
    private readonly history: ClientReportAggregatesService,
    private readonly orders: OrdersAggregatesService,
    private readonly occupancy: OccupancyReadService,
    private readonly staff: StaffService,
    private readonly reviews: ReviewsFacade,
  ) {}

  async read(
    locationId: string,
    dto: DashboardRangeDto,
  ): Promise<StaffReportData> {
    const range = await this.ranges.resolve(locationId, dto);
    const { brandId } = await this.locations.findById(locationId);
    const brandLocations = await this.locations.listByBrand(brandId);
    const scope = {
      brandId,
      brandLocationIds: brandLocations.map((item) => item.id),
      locationIds: [locationId],
      timezone: range.timezone,
    };
    const current = { from: range.from, to: range.to };
    const previous = range.compareWithPrevious
      ? { from: range.previousFrom, to: range.previousTo }
      : undefined;
    const lastDay = (window: Window) =>
      TimeUtils.zonedDateStr(new Date(window.to.getTime() - 1), range.timezone);

    const [
      performance,
      currentData,
      previousData,
      services,
      products,
      members,
    ] = await allLimited(
      [
        () =>
          this.performance.get(locationId, {
            from: TimeUtils.zonedDateStr(range.from, range.timezone),
            to: lastDay(current),
            compare: range.compareWithPrevious,
          }),
        () => this.period(locationId, scope, range.timezone, current),
        () =>
          previous
            ? this.period(locationId, scope, range.timezone, previous)
            : Promise.resolve(undefined),
        () =>
          this.bookings.serviceRevenueByStaff({
            locationIds: [locationId],
            ...current,
          }),
        () =>
          this.orders.productSalesByStaff({
            locationIds: [locationId],
            ...current,
          }),
        () => this.staff.listInLocation(locationId, StaffScope.PEOPLE),
      ],
      REPORT_QUERY_CONCURRENCY,
    );
    const staffIds = [
      ...new Set([
        ...performance.rows.map((row) => row.staffId),
        ...Object.keys(currentData.occupancy.byStaff),
      ]),
    ];
    return {
      range,
      performance,
      current: currentData,
      previous: previousData,
      services,
      products,
      names: new Map(members.map((member) => [member.id, member.name])),
      ratings: await this.reviews.getStaffSummaries(locationId, staffIds),
    };
  }

  private async period(
    locationId: string,
    scope: Omit<ClientReportRange, 'from' | 'to'>,
    timezone: string,
    window: Window,
  ): Promise<StaffReportPeriod> {
    const aggregate = { locationIds: [locationId], ...window };
    const [newClients, handled, lost, occupancy] = await allLimited(
      [
        () => this.history.newClientsByStaff({ ...scope, ...window }),
        () =>
          this.bookings.countByStaff(aggregate, [
            BookingStatus.COMPLETED,
            BookingStatus.CANCELLED,
            BookingStatus.NO_SHOW,
          ]),
        () =>
          this.bookings.countByStaff(aggregate, [
            BookingStatus.CANCELLED,
            BookingStatus.NO_SHOW,
          ]),
        () =>
          this.occupancy.calculateRange(
            locationId,
            TimeUtils.zonedDateStr(window.from, timezone),
            TimeUtils.zonedDateStr(new Date(window.to.getTime() - 1), timezone),
            undefined,
            StaffScope.PEOPLE,
          ),
      ],
      REPORT_QUERY_CONCURRENCY,
    );
    return { newClients, handled, lost, occupancy: occupancy.result };
  }
}

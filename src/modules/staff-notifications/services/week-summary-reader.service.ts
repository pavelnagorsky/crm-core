import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { DashboardPeriod } from '../../dashboard/enums/dashboard-period.enum.js';
import { AnalyticsOverviewService } from '../../dashboard/services/analytics-overview.service.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { OccupancyReadService } from '../../occupancy/services/occupancy-read.service.js';
import { StaffPerformanceService } from '../../staff-insights/services/staff-performance.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { WeekSummaryLocation } from '../interfaces/week-summary-location.interface.js';
import { WeekSummaryStaff } from '../interfaces/week-summary-staff.interface.js';

/** Visits that do not take place. */
const NOT_HAPPENING = new Set<BookingStatus>([
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
]);

/** The numbers of «Итоги недели», from the services behind «Аналитика» and the calendar. */
@Injectable()
export class WeekSummaryReader {
  constructor(
    private readonly overview: AnalyticsOverviewService,
    private readonly performance: StaffPerformanceService,
    private readonly staff: StaffService,
    private readonly bookings: BookingsFacade,
    private readonly occupancy: OccupancyReadService,
  ) {}

  /** The week before `monday` and what is booked for the one it starts. */
  async read(location: Location, monday: string): Promise<WeekSummaryLocation> {
    const { id, name, currency } = location;
    const from = TimeUtils.addDaysStr(monday, -7);
    const to = TimeUtils.addDaysStr(monday, -1);
    const { current, previous } = await this.overview.read(id, {
      period: DashboardPeriod.CUSTOM,
      from,
      to,
      compareWithPrevious: true,
    });
    const { byStatus } = current.revenue.bookingSnapshot;
    return {
      locationId: id,
      name,
      currency,
      staffTerm: locationTerms(location).person.plural,
      revenue: current.revenue.total,
      visits: current.revenue.visits,
      previous: previous
        ? { revenue: previous.revenue.total, visits: previous.revenue.visits }
        : null,
      load: current.occupancy.result.summary,
      newClients: current.cohort.summary.newVisits,
      cancelled: byStatus.get(BookingStatus.CANCELLED)?.count ?? 0,
      noShow: byStatus.get(BookingStatus.NO_SHOW)?.count ?? 0,
      staff: await this.staffRevenue(id, from, to),
      ahead: await this.ahead(id, monday),
    };
  }

  /** People only: a room or a table earns nothing by itself. */
  private async staffRevenue(
    locationId: string,
    from: string,
    to: string,
  ): Promise<WeekSummaryStaff[]> {
    const { rows } = await this.performance.get(locationId, {
      from,
      to,
      compare: false,
    });
    const names = await this.staff.namesInLocations(
      [locationId],
      rows.map((row) => row.staffId),
    );
    return rows
      .flatMap(({ staffId, current: { revenue } }) => {
        const name = names.get(staffId);
        return name && revenue.gt(0) ? [{ name, revenue }] : [];
      })
      .sort(
        (a, b) => b.revenue.cmp(a.revenue) || a.name.localeCompare(b.name, 'ru'),
      );
  }

  private async ahead(
    locationId: string,
    monday: string,
  ): Promise<WeekSummaryLocation['ahead']> {
    const sunday = TimeUtils.addDaysStr(monday, 6);
    const [{ statusCounts }, { result }] = await Promise.all([
      this.bookings.daySummary(locationId, {
        startDateFrom: monday,
        startDateTo: sunday,
      }),
      this.occupancy.calculateRange(locationId, monday, sunday),
    ]);
    return {
      bookings: statusCounts
        .filter(({ status }) => !NOT_HAPPENING.has(status))
        .reduce((sum, { count }) => sum + count, 0),
      load: result.summary,
    };
  }
}

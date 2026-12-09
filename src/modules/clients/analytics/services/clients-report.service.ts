import { Injectable } from '@nestjs/common';
import { allLimited } from '../../../../shared/async/all-limited.js';
import { ClientReportAggregatesService } from '../../../bookings/aggregates/services/client-report-aggregates.service.js';
import { ClientCohortAggregatesService } from '../../../bookings/aggregates/services/client-cohort-aggregates.service.js';
import { ClientReportRange } from '../../../bookings/interfaces/client-report-range.interface.js';
import { DashboardRangeDto } from '../../../dashboard/dto/dashboard-range.dto.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { DashboardRangeService } from '../../../dashboard/services/dashboard-range.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrdersAggregatesService } from '../../../orders/aggregates/services/orders-aggregates.service.js';
import {
  ClientsPeriodData,
  ClientsReportData,
} from '../interfaces/clients-report-data.interface.js';
import { cohortMonthStarts } from '../rules/client-cohorts.js';
import { topClients } from '../rules/top-clients.js';

/** Queries in flight at once: one open tab must not take the whole connection pool. */
const REPORT_QUERY_CONCURRENCY = 4;
const COHORT_MONTHS = 5;
const TOP_CLIENTS_LIMIT = 5;
const RETURN_DAYS = 60;

interface Window {
  from: Date;
  to: Date;
}

@Injectable()
export class ClientsReportService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly locations: LocationService,
    private readonly cohorts: ClientCohortAggregatesService,
    private readonly history: ClientReportAggregatesService,
    private readonly orders: OrdersAggregatesService,
  ) {}

  async read(
    locationId: string,
    dto: DashboardRangeDto,
  ): Promise<ClientsReportData> {
    const range = await this.ranges.resolve(locationId, dto);
    const now = new Date();
    const location = await this.locations.findById(locationId);
    const brandLocations = await this.locations.listByBrand(location.brandId);
    const scope: ClientReportRange = {
      brandId: location.brandId,
      brandLocationIds: brandLocations.map((item) => item.id),
      locationIds: [locationId],
      from: range.from,
      to: range.to,
      timezone: range.timezone,
    };
    const current = { from: range.from, to: range.to };
    const previous = range.compareWithPrevious
      ? { from: range.previousFrom, to: range.previousTo }
      : undefined;
    const cohortMonths = cohortMonthStarts(range.to, range.timezone, COHORT_MONTHS);

    const [currentData, previousData, returned, cohorts, top] =
      await allLimited(
        [
          () => this.period(scope, range, current),
          () =>
            previous
              ? this.period(scope, range, previous)
              : Promise.resolve(undefined),
          () =>
            this.history.returnedWithin(
              { ...scope, from: range.previousFrom, to: range.previousTo },
              RETURN_DAYS,
              now,
            ),
          () =>
            this.history.monthCohorts({ ...scope, from: cohortMonths[0] }, now),
          () => this.top(scope),
        ],
        REPORT_QUERY_CONCURRENCY,
      );
    return {
      range,
      now,
      current: currentData,
      previous: previousData,
      returned,
      cohorts,
      cohortMonths,
      topClients: top,
    };
  }

  private async period(
    scope: ClientReportRange,
    range: ResolvedRange,
    window: Window,
  ): Promise<ClientsPeriodData> {
    const windowScope = { ...scope, ...window };
    const [cohort, intervals] = await allLimited(
      [
        () =>
          this.cohorts.clientCohort({
            brandId: scope.brandId,
            ...window,
            granularity: range.granularity,
            timezone: range.timezone,
            locationIds: scope.locationIds,
          }),
        () => this.history.visitIntervals(windowScope, range.granularity),
      ],
      REPORT_QUERY_CONCURRENCY,
    );
    return { cohort, intervals };
  }

  private async top(scope: ClientReportRange) {
    const [visits, products] = await Promise.all([
      this.history.visitTotalsByClient(scope),
      this.orders.productSalesByClient({
        locationIds: scope.locationIds,
        from: scope.from,
        to: scope.to,
      }),
    ]);
    const best = topClients(visits, products, TOP_CLIENTS_LIMIT);
    const staff = await this.history.favouriteStaffNames(
      scope,
      best.map((client) => client.clientId),
    );
    return best.map((client) => ({
      ...client,
      favouriteStaffName: staff.get(client.clientId) ?? null,
    }));
  }
}

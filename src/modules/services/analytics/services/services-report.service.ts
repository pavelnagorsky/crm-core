import { Injectable } from '@nestjs/common';
import { allLimited } from '../../../../shared/async/all-limited.js';
import { BookingsAggregatesService } from '../../../bookings/aggregates/services/bookings-aggregates.service.js';
import { DashboardRangeDto } from '../../../dashboard/dto/dashboard-range.dto.js';
import { DashboardRangeService } from '../../../dashboard/services/dashboard-range.service.js';
import { OrdersAggregatesService } from '../../../orders/aggregates/services/orders-aggregates.service.js';
import {
  ServicesPeriodData,
  ServicesReportData,
} from '../interfaces/services-report-data.interface.js';

/** Queries in flight at once: one open tab must not take the whole connection pool. */
const REPORT_QUERY_CONCURRENCY = 4;

interface Window {
  from: Date;
  to: Date;
}

@Injectable()
export class ServicesReportService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly bookings: BookingsAggregatesService,
    private readonly orders: OrdersAggregatesService,
  ) {}

  async read(locationId: string, dto: DashboardRangeDto): Promise<ServicesReportData> {
    const range = await this.ranges.resolve(locationId, dto);
    const current = { from: range.from, to: range.to };
    const previous = range.compareWithPrevious
      ? { from: range.previousFrom, to: range.previousTo }
      : undefined;
    const [currentData, previousData, idle] = await allLimited(
      [
        () => this.period(locationId, current),
        () => (previous ? this.period(locationId, previous) : Promise.resolve(undefined)),
        () => this.bookings.idleServices(locationId, current),
      ],
      REPORT_QUERY_CONCURRENCY,
    );
    return { range, current: currentData, previous: previousData, idle };
  }

  private async period(locationId: string, window: Window): Promise<ServicesPeriodData> {
    const scope = { locationIds: [locationId], ...window };
    const [services, products] = await Promise.all([
      this.bookings.serviceSales(scope),
      this.orders.productSalesByProduct(scope),
    ]);
    return { services, products };
  }
}

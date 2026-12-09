import { Module } from '@nestjs/common';
import { I18nModule } from '../../../shared/i18n/i18n.module.js';
import { BookingTrafficModule } from '../../booking-traffic/booking-traffic.module.js';
import { DashboardModule } from '../../dashboard/dashboard.module.js';
import { OccupancyModule } from '../../occupancy/occupancy.module.js';
import { StaffModule } from '../../staff/staff.module.js';
import { BookingsAggregatesModule } from '../aggregates/bookings-aggregates.module.js';
import { BookingsReportController } from './controllers/bookings-report.controller.js';
import { BookingsReportFactory } from './factories/bookings-report.factory.js';
import { BookingsReportService } from './services/bookings-report.service.js';
import { BookingsAnalyticsController } from './controllers/bookings-analytics.controller.js';
import { BookingsAnalyticsService } from './services/bookings-analytics.service.js';

@Module({
  imports: [
    BookingsAggregatesModule,
    BookingTrafficModule,
    DashboardModule,
    I18nModule,
    OccupancyModule,
    StaffModule,
  ],
  controllers: [BookingsAnalyticsController, BookingsReportController],
  providers: [
    BookingsAnalyticsService,
    BookingsReportFactory,
    BookingsReportService,
  ],
})
export class BookingsAnalyticsModule {}

import { Module } from '@nestjs/common';
import { LocationModule } from '../../location/location.module.js';
import { BookingsAggregatesService } from './services/bookings-aggregates.service.js';
import { BookingReportAggregatesService } from './services/booking-report-aggregates.service.js';
import { ClientAcquisitionReadService } from './services/client-acquisition-read.service.js';
import { ClientBookingStatsService } from './services/client-booking-stats.service.js';
import { ClientCohortAggregatesService } from './services/client-cohort-aggregates.service.js';
import { ClientDiscountStatsService } from './services/client-discount-stats.service.js';
import { ClientReportAggregatesService } from './services/client-report-aggregates.service.js';
import { ClientRevenueAggregatesService } from './services/client-revenue-aggregates.service.js';
import { ClientVisitReadService } from './services/client-visit-read.service.js';
import { ResourceAggregatesService } from './services/resource-aggregates.service.js';
import { StaffBookingHistoryService } from './services/staff-booking-history.service.js';
import { BookingActivityService } from './services/booking-activity.service.js';
import { ServicePopularityService } from './services/service-popularity.service.js';

@Module({
  imports: [LocationModule],
  providers: [
    BookingReportAggregatesService,
    BookingsAggregatesService,
    ClientAcquisitionReadService,
    ClientBookingStatsService,
    ClientCohortAggregatesService,
    ClientDiscountStatsService,
    ClientReportAggregatesService,
    ClientRevenueAggregatesService,
    ClientVisitReadService,
    ResourceAggregatesService,
    StaffBookingHistoryService,
    BookingActivityService,
    ServicePopularityService,
  ],
  exports: [
    BookingReportAggregatesService,
    BookingsAggregatesService,
    ClientAcquisitionReadService,
    ClientBookingStatsService,
    ClientCohortAggregatesService,
    ClientDiscountStatsService,
    ClientReportAggregatesService,
    ClientRevenueAggregatesService,
    ClientVisitReadService,
    ResourceAggregatesService,
    StaffBookingHistoryService,
    BookingActivityService,
    ServicePopularityService,
  ],
})
export class BookingsAggregatesModule {}

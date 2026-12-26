import { Module } from '@nestjs/common';
import { ExportModule } from '../../shared/export/export.module.js';
import { AccessModule } from '../access/access.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OccupancyModule } from '../occupancy/occupancy.module.js';
import { OrdersAggregatesModule } from '../orders/aggregates/orders-aggregates.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { ResourceInsightsController } from './controllers/resource-insights.controller.js';
import { StaffReportController } from './controllers/staff-report.controller.js';
import { StaffPerformanceController } from './controllers/staff-performance.controller.js';
import { StaffStatusImpactController } from './controllers/staff-status-impact.controller.js';
import { ResourceExportFactory } from './factories/resource-export.factory.js';
import { StaffExportFactory } from './factories/staff-export.factory.js';
import { StaffReportFactory } from './factories/staff-report.factory.js';
import { ResourceInsightsService } from './services/resource-insights.service.js';
import { StaffReportService } from './services/staff-report.service.js';
import { StaffPerformanceService } from './services/staff-performance.service.js';
import { StaffStatusImpactService } from './services/staff-status-impact.service.js';

/** Read-only views over staff that need other domains: status impact and the staff metrics (R9). */
@Module({
  imports: [
    AccessModule,
    BillingCoreModule,
    BookingsAggregatesModule,
    DashboardModule,
    ExportModule,
    LocationModule,
    LoyaltyModule,
    OccupancyModule,
    OrdersAggregatesModule,
    PayrollModule,
    ReviewsModule,
    StaffModule,
  ],
  controllers: [
    ResourceInsightsController,
    StaffPerformanceController,
    StaffReportController,
    StaffStatusImpactController,
  ],
  providers: [
    ResourceExportFactory,
    ResourceInsightsService,
    StaffPerformanceService,
    StaffExportFactory,
    StaffReportFactory,
    StaffReportService,
    StaffStatusImpactService,
  ],
  exports: [StaffPerformanceService, StaffReportFactory, StaffReportService],
})
export class StaffInsightsModule {}

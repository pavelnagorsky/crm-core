import { Module } from '@nestjs/common';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { OccupancyModule } from '../occupancy/occupancy.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersAggregatesModule } from '../orders/aggregates/orders-aggregates.module.js';
import { PaymentsAggregatesModule } from '../payments/aggregates/payments-aggregates.module.js';
import { AnalyticsHistoryController } from './controllers/analytics-history.controller.js';
import { AnalyticsOverviewController } from './controllers/analytics-overview.controller.js';
import { LoyaltyAnalyticsController } from './controllers/loyalty-analytics.controller.js';
import { DashboardController } from './controllers/dashboard.controller.js';
import { AnalyticsKpiFactory } from './factories/analytics-kpi.factory.js';
import { AnalyticsOverviewExportFactory } from './factories/analytics-overview-export.factory.js';
import { AnalyticsOverviewFactory } from './factories/analytics-overview.factory.js';
import { DashboardBucketFactory } from './factories/dashboard-bucket.factory.js';
import { DashboardMetricFactory } from './factories/dashboard-metric.factory.js';
import { AnalyticsDataSinceService } from './services/analytics-data-since.service.js';
import { AnalyticsOverviewService } from './services/analytics-overview.service.js';
import { AnalyticsRevenueService } from './services/analytics-revenue.service.js';
import { AnalyticsWeekService } from './services/analytics-week.service.js';
import { LoyaltyReportFactory } from './factories/loyalty-report.factory.js';
import { LocationLoyaltyAnalyticsService } from './services/loyalty-analytics.service.js';
import { DashboardRangeService } from './services/dashboard-range.service.js';
import { FinanceSummaryService } from './services/finance-summary.service.js';

@Module({
  imports: [
    BookingsAggregatesModule,
    I18nModule,
    LocationModule,
    LoyaltyModule,
    OccupancyModule,
    OrdersAggregatesModule,
    PaymentsAggregatesModule,
  ],
  controllers: [
    DashboardController,
    LoyaltyAnalyticsController,
    AnalyticsOverviewController,
    AnalyticsHistoryController,
  ],
  providers: [
    AnalyticsDataSinceService,
    AnalyticsKpiFactory,
    AnalyticsOverviewFactory,
    AnalyticsOverviewExportFactory,
    AnalyticsOverviewService,
    LocationLoyaltyAnalyticsService,
    LoyaltyReportFactory,
    DashboardRangeService,
    DashboardBucketFactory,
    DashboardMetricFactory,
    AnalyticsRevenueService,
    AnalyticsWeekService,
    FinanceSummaryService,
  ],
  exports: [
    AnalyticsDataSinceService,
    AnalyticsKpiFactory,
    AnalyticsOverviewFactory,
    AnalyticsOverviewService,
    AnalyticsWeekService,
    FinanceSummaryService,
    DashboardRangeService,
    DashboardBucketFactory,
    DashboardMetricFactory,
    AnalyticsRevenueService,
    LocationLoyaltyAnalyticsService,
  ],
})
export class DashboardModule {}

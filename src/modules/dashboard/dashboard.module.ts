import { Module } from '@nestjs/common';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { OccupancyModule } from '../occupancy/occupancy.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersAggregatesModule } from '../orders/aggregates/orders-aggregates.module.js';
import { PaymentsAggregatesModule } from '../payments/aggregates/payments-aggregates.module.js';
import { AnalyticsOverviewController } from './controllers/analytics-overview.controller.js';
import { LoyaltyAnalyticsController } from './controllers/loyalty-analytics.controller.js';
import { DashboardController } from './controllers/dashboard.controller.js';
import { DashboardFacade } from './dashboard.facade.js';
import { AnalyticsKpiFactory } from './factories/analytics-kpi.factory.js';
import { AnalyticsOverviewExportFactory } from './factories/analytics-overview-export.factory.js';
import { AnalyticsOverviewFactory } from './factories/analytics-overview.factory.js';
import { DashboardBucketFactory } from './factories/dashboard-bucket.factory.js';
import { DashboardMetricFactory } from './factories/dashboard-metric.factory.js';
import { DashboardSeriesFactory } from './factories/dashboard-series.factory.js';
import { AnalyticsOverviewService } from './services/analytics-overview.service.js';
import { AnalyticsRevenueService } from './services/analytics-revenue.service.js';
import { DashboardWidgetFactory } from './factories/dashboard-widget.factory.js';
import { LoyaltyReportFactory } from './factories/loyalty-report.factory.js';
import { LocationLoyaltyAnalyticsService } from './services/loyalty-analytics.service.js';
import { DashboardContextService } from './services/dashboard-context.service.js';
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
  ],
  providers: [
    AnalyticsKpiFactory,
    AnalyticsOverviewFactory,
    AnalyticsOverviewExportFactory,
    AnalyticsOverviewService,
    LocationLoyaltyAnalyticsService,
    LoyaltyReportFactory,
    DashboardContextService,
    DashboardWidgetFactory,
    DashboardFacade,
    DashboardRangeService,
    DashboardBucketFactory,
    DashboardMetricFactory,
    DashboardSeriesFactory,
    AnalyticsRevenueService,
    FinanceSummaryService,
  ],
  exports: [
    AnalyticsKpiFactory,
    DashboardRangeService,
    DashboardBucketFactory,
    DashboardMetricFactory,
    DashboardSeriesFactory,
    AnalyticsRevenueService,
    LocationLoyaltyAnalyticsService,
  ],
})
export class DashboardModule {}

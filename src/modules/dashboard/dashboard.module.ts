import { Module } from '@nestjs/common';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsAggregatesModule } from '../payments/aggregates/payments-aggregates.module.js';
import { CertificateAnalyticsController } from './controllers/certificate-analytics.controller.js';
import { DashboardController } from './controllers/dashboard.controller.js';
import { DashboardFacade } from './dashboard.facade.js';
import { DashboardBucketFactory } from './factories/dashboard-bucket.factory.js';
import { DashboardMetricFactory } from './factories/dashboard-metric.factory.js';
import { DashboardSeriesFactory } from './factories/dashboard-series.factory.js';
import { DashboardWidgetFactory } from './factories/dashboard-widget.factory.js';
import { CertificateAnalyticsService } from './services/certificate-analytics.service.js';
import { DashboardContextService } from './services/dashboard-context.service.js';
import { DashboardRangeService } from './services/dashboard-range.service.js';
import { FinanceSummaryService } from './services/finance-summary.service.js';

@Module({
  imports: [
    BookingsAggregatesModule,
    I18nModule,
    LocationModule,
    LoyaltyModule,
    OrdersModule,
    PaymentsAggregatesModule,
  ],
  controllers: [DashboardController, CertificateAnalyticsController],
  providers: [
    CertificateAnalyticsService,
    DashboardContextService,
    DashboardWidgetFactory,
    DashboardFacade,
    DashboardRangeService,
    DashboardBucketFactory,
    DashboardMetricFactory,
    DashboardSeriesFactory,
    FinanceSummaryService,
  ],
  exports: [
    DashboardRangeService,
    DashboardBucketFactory,
    DashboardMetricFactory,
    DashboardSeriesFactory,
  ],
})
export class DashboardModule {}

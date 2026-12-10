import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { DashboardModule } from '../../dashboard/dashboard.module.js';
import { OrdersAggregatesModule } from '../../orders/aggregates/orders-aggregates.module.js';
import { ServicesAnalyticsController } from './controllers/services-analytics.controller.js';
import { ServicesReportController } from './controllers/services-report.controller.js';
import { ProductsAnalyticsModule } from '../../products/analytics/products-analytics.module.js';
import { CatalogExportFactory } from './factories/catalog-export.factory.js';
import { ServicesReportFactory } from './factories/services-report.factory.js';
import { ServicesAnalyticsService } from './services/services-analytics.service.js';
import { ServicesReportService } from './services/services-report.service.js';

@Module({
  imports: [
    BookingsAggregatesModule,
    DashboardModule,
    OrdersAggregatesModule,
    ProductsAnalyticsModule,
  ],
  controllers: [ServicesAnalyticsController, ServicesReportController],
  providers: [
    CatalogExportFactory,
    ServicesAnalyticsService,
    ServicesReportFactory,
    ServicesReportService,
  ],
})
export class ServicesAnalyticsModule {}

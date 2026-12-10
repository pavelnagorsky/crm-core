import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { DashboardModule } from '../../dashboard/dashboard.module.js';
import { OrdersAggregatesModule } from '../../orders/aggregates/orders-aggregates.module.js';
import { ProductsReportController } from './controllers/products-report.controller.js';
import { ProductsReportFactory } from './factories/products-report.factory.js';
import { ProductsReportService } from './services/products-report.service.js';
import { ProductsAnalyticsController } from './controllers/products-analytics.controller.js';
import { ProductsAnalyticsService } from './services/products-analytics.service.js';
import { ProductsAnalyticsWidgetFactory } from './factories/products-analytics-widget.factory.js';

@Module({
  imports: [BookingsAggregatesModule, DashboardModule, OrdersAggregatesModule],
  controllers: [ProductsAnalyticsController, ProductsReportController],
  providers: [
    ProductsAnalyticsService,
    ProductsAnalyticsWidgetFactory,
    ProductsReportFactory,
    ProductsReportService,
  ],
  exports: [ProductsReportFactory, ProductsReportService],
})
export class ProductsAnalyticsModule {}

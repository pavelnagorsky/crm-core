import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { DashboardModule } from '../../dashboard/dashboard.module.js';
import { OrdersAggregatesModule } from '../../orders/aggregates/orders-aggregates.module.js';
import { ProductsReportController } from './controllers/products-report.controller.js';
import { ProductsReportFactory } from './factories/products-report.factory.js';
import { ProductsReportService } from './services/products-report.service.js';

@Module({
  imports: [BookingsAggregatesModule, DashboardModule, OrdersAggregatesModule],
  controllers: [ProductsReportController],
  providers: [
    ProductsReportFactory,
    ProductsReportService,
  ],
  exports: [ProductsReportFactory, ProductsReportService],
})
export class ProductsAnalyticsModule {}

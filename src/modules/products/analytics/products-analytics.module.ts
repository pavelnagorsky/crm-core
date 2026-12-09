import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { DashboardModule } from '../../dashboard/dashboard.module.js';
import { OrdersAggregatesModule } from '../../orders/aggregates/orders-aggregates.module.js';
import { ProductsAnalyticsController } from './controllers/products-analytics.controller.js';
import { ProductsAnalyticsService } from './services/products-analytics.service.js';
import { ProductsAnalyticsWidgetFactory } from './factories/products-analytics-widget.factory.js';

@Module({
  imports: [BookingsAggregatesModule, DashboardModule, OrdersAggregatesModule],
  controllers: [ProductsAnalyticsController],
  providers: [ProductsAnalyticsService, ProductsAnalyticsWidgetFactory],
})
export class ProductsAnalyticsModule {}

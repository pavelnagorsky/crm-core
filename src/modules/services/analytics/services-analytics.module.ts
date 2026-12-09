import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { DashboardModule } from '../../dashboard/dashboard.module.js';
import { OrdersAggregatesModule } from '../../orders/aggregates/orders-aggregates.module.js';
import { ServicesAnalyticsController } from './controllers/services-analytics.controller.js';
import { ServicesReportController } from './controllers/services-report.controller.js';
import { ServicesReportFactory } from './factories/services-report.factory.js';
import { ServicesAnalyticsService } from './services/services-analytics.service.js';
import { ServicesReportService } from './services/services-report.service.js';

@Module({
  imports: [BookingsAggregatesModule, DashboardModule, OrdersAggregatesModule],
  controllers: [ServicesAnalyticsController, ServicesReportController],
  providers: [ServicesAnalyticsService, ServicesReportFactory, ServicesReportService],
})
export class ServicesAnalyticsModule {}

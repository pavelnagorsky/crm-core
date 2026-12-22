import { Module } from '@nestjs/common';
import { I18nModule } from '../../../shared/i18n/i18n.module.js';
import { ClientsModule } from '../clients.module.js';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { DashboardModule } from '../../dashboard/dashboard.module.js';
import { OrdersAggregatesModule } from '../../orders/aggregates/orders-aggregates.module.js';
import { LocationModule } from '../../location/location.module.js';
import { ClientsReportController } from './controllers/clients-report.controller.js';
import { ClientsExportFactory } from './factories/clients-export.factory.js';
import { ClientsReportFactory } from './factories/clients-report.factory.js';
import { ClientsReportService } from './services/clients-report.service.js';
import { ClientsAnalyticsController } from './controllers/clients-analytics.controller.js';
import { ClientsAnalyticsService } from './services/clients-analytics.service.js';

@Module({
  imports: [
    BookingsAggregatesModule,
    ClientsModule,
    DashboardModule,
    I18nModule,
    LocationModule,
    OrdersAggregatesModule,
  ],
  controllers: [ClientsAnalyticsController, ClientsReportController],
  providers: [
    ClientsAnalyticsService,
    ClientsExportFactory,
    ClientsReportFactory,
    ClientsReportService,
  ],
  exports: [ClientsReportFactory, ClientsReportService],
})
export class ClientsAnalyticsModule {}

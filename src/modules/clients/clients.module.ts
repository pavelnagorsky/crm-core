import { Module } from '@nestjs/common';
import { ExportModule } from '../../shared/export/export.module.js';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { LocationModule } from '../location/location.module.js';
import { OrdersAggregatesModule } from '../orders/aggregates/orders-aggregates.module.js';
import { ClientsExportService } from './export/services/clients-export.service.js';
import { ClientsController } from './controllers/clients.controller.js';
import { ClientsImportService } from './import/services/clients-import.service.js';
import { ClientsSheetService } from './import/services/clients-sheet.service.js';
import { ClientActivityReconcileCron } from './jobs/client-activity-reconcile.cron.js';
import { ClientActivityService } from './services/client-activity.service.js';
import { ClientListService } from './services/client-list.service.js';
import { ClientsService } from './services/clients.service.js';
import { ClientAcquisitionSubscriber } from './subscribers/client-acquisition.subscriber.js';
import { ClientActivitySubscriber } from './subscribers/client-activity.subscriber.js';

@Module({
  imports: [
    BookingsAggregatesModule,
    OrdersAggregatesModule,
    LocationModule,
    ExportModule,
    I18nModule,
  ],
  controllers: [ClientsController],
  providers: [
    ClientsService,
    ClientListService,
    ClientAcquisitionSubscriber,
    ClientActivitySubscriber,
    ClientActivityService,
    ClientActivityReconcileCron,
    ClientsSheetService,
    ClientsImportService,
    ClientsExportService,
  ],
  exports: [ClientsService, ClientListService],
})
export class ClientsModule {}

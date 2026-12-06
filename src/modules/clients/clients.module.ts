import { Module } from '@nestjs/common';
import { ExportModule } from '../../shared/export/export.module.js';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { ClientsExportService } from './export/services/clients-export.service.js';
import { ClientsController } from './controllers/clients.controller.js';
import { ClientsImportService } from './import/services/clients-import.service.js';
import { ClientsSheetService } from './import/services/clients-sheet.service.js';
import { ClientsService } from './services/clients.service.js';
import { ClientAcquisitionSubscriber } from './subscribers/client-acquisition.subscriber.js';

@Module({
  imports: [BookingsAggregatesModule, ExportModule, I18nModule],
  controllers: [ClientsController],
  providers: [
    ClientsService,
    ClientAcquisitionSubscriber,
    ClientsSheetService,
    ClientsImportService,
    ClientsExportService,
  ],
  exports: [ClientsService],
})
export class ClientsModule {}

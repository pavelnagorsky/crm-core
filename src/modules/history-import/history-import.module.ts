import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AccessDirectoryModule } from '../access/directory/access-directory.module.js';
import { BookingChannelsModule } from '../booking-channels/booking-channels.module.js';
import { BookingTrafficModule } from '../booking-traffic/booking-traffic.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { LocationDirectoryModule } from '../location/directory/location-directory.module.js';
import { LoyaltyBonusesModule } from '../loyalty-bonuses/loyalty-bonuses.module.js';
import { LoyaltyCabinetModule } from '../loyalty-cabinet/loyalty-cabinet.module.js';
import { PayrollSyncModule } from '../payroll-sync/payroll-sync.module.js';
import { UserDirectoryModule } from '../user/directory/user-directory.module.js';
import { HistoryImportController } from './controllers/history-import.controller.js';
import { HistoryClockInterceptor } from './interceptors/history-clock.interceptor.js';
import { HistoryActorService } from './services/history-actor.service.js';
import { HistoryBackfillService } from './services/history-backfill.service.js';
import { HistoryImportsService } from './services/history-imports.service.js';
import { HistoryIntegrityService } from './services/history-integrity.service.js';
import { HistoryStepsService } from './services/history-steps.service.js';

/**
 * Filling a business with a past through the usual operations (crm-frontend docs/demo-seeding-plan.md, section 4): only
 * for the platform admin, never for the AI agents. Owns `HistoryImport`. A top module: nothing imports it.
 */
@Module({
  imports: [
    AccessDirectoryModule,
    BookingChannelsModule,
    BookingTrafficModule,
    BookingsModule,
    ClientsModule,
    LocationDirectoryModule,
    LoyaltyBonusesModule,
    LoyaltyCabinetModule,
    PayrollSyncModule,
    UserDirectoryModule,
  ],
  controllers: [HistoryImportController],
  providers: [
    HistoryActorService,
    HistoryBackfillService,
    HistoryImportsService,
    HistoryIntegrityService,
    HistoryStepsService,
    { provide: APP_INTERCEPTOR, useClass: HistoryClockInterceptor },
  ],
})
export class HistoryImportModule {}

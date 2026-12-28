import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { ExportModule } from '../../shared/export/export.module.js';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { BonusAdjustmentsController } from './controllers/bonus-adjustments.controller.js';
import { BonusProgramController } from './controllers/bonus-program.controller.js';
import { BonusesController } from './controllers/bonuses.controller.js';
import { ClientBonusController } from './controllers/client-bonus.controller.js';
import { BonusDailyJob } from './jobs/bonus-daily.job.js';
import { BonusProgramModule } from './program/bonus-program.module.js';
import { BonusAccountsQuery } from './services/bonus-accounts.query.js';
import { BonusAdjustmentService } from './services/bonus-adjustment.service.js';
import { BonusDailyService } from './services/bonus-daily.service.js';
import { BonusExportService } from './services/bonus-export.service.js';
import { BonusLevelChangeService } from './services/bonus-level-change.service.js';
import { BonusNoticeLocationService } from './services/bonus-notice-location.service.js';
import { BonusReadService } from './services/bonus-read.service.js';
import { BonusLevelRecountService } from './services/bonus-level-recount.service.js';
import { BonusPreviewStatsService } from './services/bonus-preview-stats.service.js';
import { BonusProgramService } from './services/bonus-program.service.js';
import { BonusRewardsService } from './services/bonus-rewards.service.js';
import { LoyaltyPurchasesService } from './services/loyalty-purchases.service.js';
import { PurchaseSourceReader } from './services/purchase-source.reader.js';
import { PurchaseSyncService } from './services/purchase-sync.service.js';
import { BonusEventsSubscriber } from './subscribers/bonus-events.subscriber.js';

/**
 * Bonuses and levels (docs/loyalty-stage2-api.md): the program save, purchases of visits and
 * sales, level recount, setup hints, daily expiry and notices, manual operations, cabinet reads. The program tables belong to BonusProgramModule; bonus
 * accounts and their journal to LoyaltyModule. A top module: it reads visits, orders and payments
 * through their facades. Only the history import takes its daily work.
 */
@Module({
  imports: [
    BonusProgramModule,
    LoyaltyModule,
    LocationModule,
    BookingsModule,
    BookingsAggregatesModule,
    ClientsModule,
    ClientNotificationsModule,
    DashboardModule,
    ExportModule,
    I18nModule,
    OrdersModule,
    PaymentsModule,
  ],
  controllers: [
    BonusProgramController,
    BonusesController,
    BonusAdjustmentsController,
    ClientBonusController,
  ],
  providers: [
    BonusProgramService,
    BonusLevelRecountService,
    BonusPreviewStatsService,
    LoyaltyPurchasesService,
    PurchaseSourceReader,
    PurchaseSyncService,
    BonusRewardsService,
    BonusLevelChangeService,
    BonusEventsSubscriber,
    BonusNoticeLocationService,
    BonusDailyService,
    BonusDailyJob,
    BonusAdjustmentService,
    BonusAccountsQuery,
    BonusReadService,
    BonusExportService,
  ],
  exports: [BonusDailyService],
})
export class LoyaltyBonusesModule {}

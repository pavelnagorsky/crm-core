import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { BonusProgramController } from './controllers/bonus-program.controller.js';
import { BonusProgramModule } from './program/bonus-program.module.js';
import { BonusLevelChangeService } from './services/bonus-level-change.service.js';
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
 * sales, level recount, setup hints. The program tables belong to BonusProgramModule; bonus
 * accounts and their journal to LoyaltyModule. A top module: it reads visits, orders and payments
 * through their facades, and nothing imports it.
 */
@Module({
  imports: [
    BonusProgramModule,
    LoyaltyModule,
    LocationModule,
    BookingsModule,
    BookingsAggregatesModule,
    ClientsModule,
    OrdersModule,
    PaymentsModule,
  ],
  controllers: [BonusProgramController],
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
  ],
})
export class LoyaltyBonusesModule {}

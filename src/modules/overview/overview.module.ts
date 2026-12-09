import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingChannelsModule } from '../booking-channels/booking-channels.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { SmsConnectionModule } from '../sms-connection/sms-connection.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { OverviewController } from './controllers/overview.controller.js';
import { OverviewAttentionService } from './services/overview-attention.service.js';

@Module({
  imports: [
    BookingsModule,
    SmsConnectionModule,
    ReviewsModule,
    InventoryModule,
    StaffModule,
    LoyaltyModule,
    BillingCoreModule,
    LocationModule,
    ClientsModule,
    BookingChannelsModule,
    ServiceCatalogModule,
  ],
  controllers: [OverviewController],
  providers: [OverviewAttentionService],
})
export class OverviewModule {}

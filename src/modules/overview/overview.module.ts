import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { GroupSessionsModule } from '../group-sessions/group-sessions.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { SmsConnectionModule } from '../sms-connection/sms-connection.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { OverviewController } from './controllers/overview.controller.js';
import { OverviewAttentionService } from './services/overview-attention.service.js';

@Module({
  imports: [
    BookingsModule,
    GroupSessionsModule,
    SmsConnectionModule,
    ReviewsModule,
    InventoryModule,
    StaffModule,
    LoyaltyModule,
    BillingCoreModule,
    LocationModule,
  ],
  controllers: [OverviewController],
  providers: [OverviewAttentionService],
  exports: [OverviewAttentionService],
})
export class OverviewModule {}

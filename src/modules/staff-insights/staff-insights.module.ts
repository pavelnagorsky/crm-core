import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersAggregatesModule } from '../orders/aggregates/orders-aggregates.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { StaffStatusImpactController } from './controllers/staff-status-impact.controller.js';
import { StaffStatusImpactService } from './services/staff-status-impact.service.js';

/** Read-only views over staff that need other domains: status impact now, performance later. */
@Module({
  imports: [
    AccessModule,
    BillingCoreModule,
    BookingsAggregatesModule,
    LocationModule,
    LoyaltyModule,
    OrdersAggregatesModule,
    PayrollModule,
    ReviewsModule,
    StaffModule,
  ],
  controllers: [StaffStatusImpactController],
  providers: [StaffStatusImpactService],
})
export class StaffInsightsModule {}

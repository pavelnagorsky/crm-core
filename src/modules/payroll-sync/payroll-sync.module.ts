import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { PayrollSourceSyncService } from './services/payroll-source-sync.service.js';
import { PayrollEarningsSubscriber } from './subscribers/payroll-earnings.subscriber.js';

/**
 * Staff commissions as a reaction to visits, sales and loyalty (docs/refactoring-plan.md, D1): the
 * one module that knows both payroll and its sources, so bookings, orders and loyalty do not
 * import payroll and payroll does not import them.
 */
@Module({
  imports: [
    BookingsModule,
    OrdersModule,
    LoyaltyModule,
    LocationModule,
    PayrollModule,
  ],
  providers: [PayrollSourceSyncService, PayrollEarningsSubscriber],
})
export class PayrollSyncModule {}

import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { LocationModule } from '../../location/location.module.js';
import { PaymentsAggregatesModule } from '../../payments/aggregates/payments-aggregates.module.js';
import { ClientOrderStatsService } from './services/client-order-stats.service.js';
import { OrdersAggregatesService } from './services/orders-aggregates.service.js';
import { StaffSalesHistoryService } from './services/staff-sales-history.service.js';
import { OrderActivityService } from './services/order-activity.service.js';

/**
 * Read-only sums over orders for analytics, the client card, the client read model and staff
 * screens. A module of its own, so clients and staff take it without importing OrdersModule.
 */
@Module({
  imports: [BookingsAggregatesModule, LocationModule, PaymentsAggregatesModule],
  providers: [
    ClientOrderStatsService,
    OrdersAggregatesService,
    StaffSalesHistoryService,
    OrderActivityService,
  ],
  exports: [
    ClientOrderStatsService,
    OrdersAggregatesService,
    StaffSalesHistoryService,
    OrderActivityService,
  ],
})
export class OrdersAggregatesModule {}

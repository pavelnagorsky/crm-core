import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { ClientsModule } from '../../clients/clients.module.js';
import { LocationModule } from '../../location/location.module.js';
import { OrdersModule } from '../../orders/orders.module.js';
import { PaymentsModule } from '../../payments/payments.module.js';
import { ReviewsModule } from '../../reviews/reviews.module.js';
import { StaffModule } from '../../staff/staff.module.js';
import { ClientStatsController } from './controllers/client-stats.controller.js';
import { ClientStatsService } from './services/client-stats.service.js';

/** GET /brands/:brandId/clients/:clientId/stats: the statistics of the client card. */
@Module({
  imports: [
    BookingsAggregatesModule,
    ClientsModule,
    LocationModule,
    OrdersModule,
    PaymentsModule,
    ReviewsModule,
    StaffModule,
  ],
  controllers: [ClientStatsController],
  providers: [ClientStatsService],
})
export class ClientStatsModule {}

import { Module } from '@nestjs/common';
import { BookingsModule } from '../../bookings/bookings.module.js';
import { ClientsModule } from '../../clients/clients.module.js';
import { LocationModule } from '../../location/location.module.js';
import { OrdersModule } from '../../orders/orders.module.js';
import { PaymentsModule } from '../../payments/payments.module.js';
import { StaffModule } from '../../staff/staff.module.js';
import { ClientHistoryController } from './controllers/client-history.controller.js';
import { ClientHistoryAccessService } from './services/client-history-access.service.js';
import { ClientHistoryService } from './services/client-history.service.js';

/** The history tab of the client card: bookings, sales, products and payments of a client. */
@Module({
  imports: [
    BookingsModule,
    OrdersModule,
    PaymentsModule,
    ClientsModule,
    LocationModule,
    StaffModule,
  ],
  controllers: [ClientHistoryController],
  providers: [ClientHistoryService, ClientHistoryAccessService],
  exports: [ClientHistoryService],
})
export class ClientHistoryModule {}

import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { BookingChannelsModule } from '../booking-channels/booking-channels.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { GroupSessionOccupancyModule } from '../group-sessions/group-session-occupancy.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { ProductsModule } from '../products/products.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { SmsConnectionModule } from '../sms-connection/sms-connection.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { LocationSetupController } from './controllers/location-setup.controller.js';
import { LocationSetupService } from './services/location-setup.service.js';

/** The launch screen of a location: docs/onboarding-plan.md in crm-frontend. */
@Module({
  imports: [
    AccessModule,
    BookingChannelsModule,
    ClientsModule,
    GroupSessionOccupancyModule,
    LocationModule,
    LoyaltyModule,
    PayrollModule,
    ProductsModule,
    ServiceCatalogModule,
    SmsConnectionModule,
    StaffModule,
  ],
  controllers: [LocationSetupController],
  providers: [LocationSetupService],
})
export class LocationSetupModule {}

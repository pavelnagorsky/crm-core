import { Module } from '@nestjs/common';
import { ClientsModule } from '../../clients/clients.module.js';
import { LocationModule } from '../../location/location.module.js';
import { OrdersModule } from '../../orders/orders.module.js';
import { LoyaltyModule } from '../loyalty.module.js';
import { CertificateLookupController } from './controllers/certificate-lookup.controller.js';
import { CertificateLookupService } from './services/certificate-lookup.service.js';

/**
 * Certificate lookup before a payment. Separate from LoyaltyModule, which orders and payments
 * import: the lookup reads orders.
 */
@Module({
  imports: [LoyaltyModule, OrdersModule, LocationModule, ClientsModule],
  controllers: [CertificateLookupController],
  providers: [CertificateLookupService],
})
export class CertificateLookupModule {}

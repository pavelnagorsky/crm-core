import { Module } from '@nestjs/common';
import { ClientsModule } from '../../clients/clients.module.js';
import { LocationModule } from '../../location/location.module.js';
import { OrdersModule } from '../../orders/orders.module.js';
import { LoyaltyModule } from '../loyalty.module.js';
import { BonusPaymentController } from './controllers/bonus-payment.controller.js';
import { CertificateLookupController } from './controllers/certificate-lookup.controller.js';
import { BonusPaymentLookupService } from './services/bonus-payment-lookup.service.js';
import { CertificateLookupService } from './services/certificate-lookup.service.js';

/**
 * Certificate and bonus lookups of the payment window. Separate from LoyaltyModule, which orders
 * and payments import: the lookups read orders.
 */
@Module({
  imports: [LoyaltyModule, OrdersModule, LocationModule, ClientsModule],
  controllers: [CertificateLookupController, BonusPaymentController],
  providers: [CertificateLookupService, BonusPaymentLookupService],
})
export class CertificateLookupModule {}

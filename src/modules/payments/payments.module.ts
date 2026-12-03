import { Module } from '@nestjs/common';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { PaymentsFacade } from './payments.facade.js';
import { ClientPaymentHistoryService } from './services/client-payment-history.service.js';
import { PaymentLedgerService } from './services/payment-ledger.service.js';
import { PaymentReadService } from './services/payment-read.service.js';

/** Owns PaymentOperation and Payment. No controllers: Orders and Bookings expose the API. */
@Module({
  imports: [LocationModule, LoyaltyModule],
  providers: [
    PaymentsFacade,
    PaymentLedgerService,
    PaymentReadService,
    ClientPaymentHistoryService,
  ],
  exports: [PaymentsFacade, ClientPaymentHistoryService],
})
export class PaymentsModule {}

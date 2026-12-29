import { Module } from '@nestjs/common';
import { BrandDirectoryModule } from '../../brand/directory/brand-directory.module.js';
import { BillingCoreModule } from '../billing-core.module.js';
import { BillingDocumentsModule } from '../documents/billing-documents.module.js';
import { BillingMailModule } from '../mail/billing-mail.module.js';
import { BillingUsageModule } from '../usage/billing-usage.module.js';
import { AdminPaymentLinksController } from './controllers/admin-payment-links.controller.js';
import { PublicPaymentLinksController } from './controllers/public-payment-links.controller.js';
import { AdminPaymentLinksService } from './services/admin-payment-links.service.js';
import { PayPageService } from './services/pay-page.service.js';
import { PaymentLinkAddressService } from './services/payment-link-address.service.js';
import { PaymentLinkOfferService } from './services/payment-link-offer.service.js';

/** Links an administrator sends to be paid by, and the page behind them. */
@Module({
  imports: [
    BillingCoreModule,
    BillingUsageModule,
    BillingMailModule,
    BillingDocumentsModule,
    BrandDirectoryModule,
  ],
  controllers: [AdminPaymentLinksController, PublicPaymentLinksController],
  providers: [
    PaymentLinkAddressService,
    PaymentLinkOfferService,
    AdminPaymentLinksService,
    PayPageService,
  ],
})
export class BillingLinksModule {}

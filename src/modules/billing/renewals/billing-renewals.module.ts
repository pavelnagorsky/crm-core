import { Module } from '@nestjs/common';
import { AccessModule } from '../../access/access.module.js';
import { BillingCoreModule } from '../billing-core.module.js';
import { BillingUsageModule } from '../usage/billing-usage.module.js';
import { AutoRenewalService } from './services/auto-renewal.service.js';
import { RenewalOfferService } from './services/renewal-offer.service.js';
import { RenewalQuoteService } from './services/renewal-quote.service.js';
import { RenewalRunService } from './services/renewal-run.service.js';
import { RenewalStateService } from './services/renewal-state.service.js';

/** Decides about auto-renewal. Outside the core: it depends on how many people and branches a business has. */
@Module({
  imports: [BillingCoreModule, BillingUsageModule, AccessModule],
  providers: [
    RenewalOfferService,
    RenewalStateService,
    RenewalQuoteService,
    RenewalRunService,
    AutoRenewalService,
  ],
  exports: [RenewalQuoteService, RenewalRunService, AutoRenewalService],
})
export class BillingRenewalsModule {}

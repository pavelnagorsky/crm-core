import { Module } from '@nestjs/common';
import { BrandModule } from '../brand/brand.module.js';
import { LocationModule } from '../location/location.module.js';
import { CertificateTemplatesController } from './controllers/certificate-templates.controller.js';
import { LocationCertificateTemplatesController } from './controllers/location-certificate-templates.controller.js';
import { LoyaltyFacade } from './loyalty.facade.js';
import { CertificateOrderReadsService } from './services/certificate-order-reads.service.js';
import { CertificateTemplatesService } from './services/certificate-templates.service.js';
import { LoyaltyAccountsService } from './services/loyalty-accounts.service.js';
import { LoyaltyAnalyticsService } from './services/loyalty-analytics.service.js';
import { LoyaltyLedgerService } from './services/loyalty-ledger.service.js';
import { LoyaltyPublicService } from './services/loyalty-public.service.js';

/** Loyalty: gift certificates, their templates and the balance journal (docs/loyalty-stage1-api.md). */
@Module({
  imports: [BrandModule, LocationModule],
  controllers: [
    CertificateTemplatesController,
    LocationCertificateTemplatesController,
  ],
  providers: [
    CertificateTemplatesService,
    LoyaltyAccountsService,
    LoyaltyLedgerService,
    LoyaltyPublicService,
    LoyaltyAnalyticsService,
    CertificateOrderReadsService,
    LoyaltyFacade,
  ],
  exports: [LoyaltyFacade],
})
export class LoyaltyModule {}

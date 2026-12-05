import { Module } from '@nestjs/common';
import { BrandModule } from '../brand/brand.module.js';
import { LocationModule } from '../location/location.module.js';
import { AbonementSettingsController } from './controllers/abonement-settings.controller.js';
import { AbonementTemplatesController } from './controllers/abonement-templates.controller.js';
import { LocationAbonementTemplatesController } from './controllers/location-abonement-templates.controller.js';
import { CertificateTemplatesController } from './controllers/certificate-templates.controller.js';
import { LocationCertificateTemplatesController } from './controllers/location-certificate-templates.controller.js';
import { LoyaltyFacade } from './loyalty.facade.js';
import { AbonementPublicReadsService } from './services/abonement-public-reads.service.js';
import { AbonementTemplatesService } from './services/abonement-templates.service.js';
import { AbonementCoverageService } from './services/abonement-coverage.service.js';
import { AbonementReserveQuery } from './services/abonement-reserve.query.js';
import { CertificateOrderReadsService } from './services/certificate-order-reads.service.js';
import { CertificateTemplatesService } from './services/certificate-templates.service.js';
import { LoyaltyAccountsService } from './services/loyalty-accounts.service.js';
import { LoyaltyAnalyticsService } from './services/loyalty-analytics.service.js';
import { LoyaltyLedgerService } from './services/loyalty-ledger.service.js';
import { LoyaltyPublicService } from './services/loyalty-public.service.js';

/** Loyalty: gift certificates and abonements, their templates and the balance journal (docs/loyalty-stage1-api.md, docs/loyalty-stage3-api.md). */
@Module({
  imports: [BrandModule, LocationModule],
  controllers: [
    CertificateTemplatesController,
    LocationCertificateTemplatesController,
    AbonementTemplatesController,
    LocationAbonementTemplatesController,
    AbonementSettingsController,
  ],
  providers: [
    AbonementPublicReadsService,
    AbonementTemplatesService,
    AbonementCoverageService,
    AbonementReserveQuery,
    CertificateTemplatesService,
    LoyaltyAccountsService,
    LoyaltyLedgerService,
    LoyaltyPublicService,
    LoyaltyAnalyticsService,
    CertificateOrderReadsService,
    LoyaltyFacade,
  ],
  exports: [LoyaltyFacade, AbonementPublicReadsService],
})
export class LoyaltyModule {}

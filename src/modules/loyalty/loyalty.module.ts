import { Module } from '@nestjs/common';
import { BrandModule } from '../brand/brand.module.js';
import { BrandCountersModule } from '../brand/counters/brand-counters.module.js';
import { LocationModule } from '../location/location.module.js';
import { BonusProgramModule } from '../loyalty-bonuses/program/bonus-program.module.js';
import { BonusLedgerFacade } from './bonus-ledger.facade.js';
import { AbonementSettingsController } from './controllers/abonement-settings.controller.js';
import { AbonementTemplatesController } from './controllers/abonement-templates.controller.js';
import { LocationAbonementTemplatesController } from './controllers/location-abonement-templates.controller.js';
import { CertificateTemplatesController } from './controllers/certificate-templates.controller.js';
import { LocationCertificateTemplatesController } from './controllers/location-certificate-templates.controller.js';
import { LoyaltyAudienceFacade } from './loyalty-audience.facade.js';
import { LoyaltyFacade } from './loyalty.facade.js';
import { AbonementPublicReadsService } from './services/abonement-public-reads.service.js';
import { AbonementTemplatesService } from './services/abonement-templates.service.js';
import { AbonementCoverageService } from './services/abonement-coverage.service.js';
import { BonusAccountsService } from './services/bonus-accounts.service.js';
import { BonusLedgerService } from './services/bonus-ledger.service.js';
import { BonusTermsService } from './services/bonus-terms.service.js';
import { AbonementReserveQuery } from './services/abonement-reserve.query.js';
import { CertificateOrderReadsService } from './services/certificate-order-reads.service.js';
import { CertificateTemplatesService } from './services/certificate-templates.service.js';
import { ClientBonusView } from './services/client-bonus-view.service.js';
import { LoyaltyAccountsService } from './services/loyalty-accounts.service.js';
import { LoyaltySalesReportService } from './services/loyalty-sales-report.service.js';
import { LoyaltyAnalyticsService } from './services/loyalty-analytics.service.js';
import { AbonementLedgerService } from './services/abonement-ledger.service.js';
import { CertificateLedgerService } from './services/certificate-ledger.service.js';
import { LoyaltyJournalService } from './services/loyalty-journal.service.js';
import { LoyaltyLedgerFacade } from './loyalty-ledger.facade.js';
import { LoyaltyPublicService } from './services/loyalty-public.service.js';
import { LoyaltySellerHistoryService } from './services/loyalty-seller-history.service.js';
import { LoyaltyTemplatesFacade } from './loyalty-templates.facade.js';
import { LoyaltyUsageService } from './services/loyalty-usage.service.js';

/**
 * Loyalty: gift certificates, abonements and bonus accounts, their templates and the balance journal
 * (docs/loyalty-stage1-api.md, docs/loyalty-stage2-api.md, docs/loyalty-stage3-api.md). The bonus
 * program and purchases live in loyalty-bonuses.
 */
@Module({
  imports: [
    BrandModule,
    BrandCountersModule,
    LocationModule,
    BonusProgramModule,
  ],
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
    BonusAccountsService,
    BonusTermsService,
    CertificateTemplatesService,
    ClientBonusView,
    LoyaltyAccountsService,
    LoyaltyJournalService,
    CertificateLedgerService,
    AbonementLedgerService,
    LoyaltyLedgerFacade,
    LoyaltyPublicService,
    LoyaltyAnalyticsService,
    LoyaltySalesReportService,
    CertificateOrderReadsService,
    LoyaltyAudienceFacade,
    LoyaltyFacade,
    LoyaltyTemplatesFacade,
    LoyaltySellerHistoryService,
    BonusLedgerService,
    BonusLedgerFacade,
    LoyaltyUsageService,
  ],
  exports: [
    LoyaltyAudienceFacade,
    LoyaltyFacade,
    LoyaltyTemplatesFacade,
    LoyaltyLedgerFacade,
    AbonementLedgerService,
    AbonementPublicReadsService,
    ClientBonusView,
    LoyaltySellerHistoryService,
    BonusLedgerFacade,
    LoyaltyUsageService,
  ],
})
export class LoyaltyModule {}

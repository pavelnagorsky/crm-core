import { Module } from '@nestjs/common';
import { BookingPageLinksModule } from '../booking-channels/booking-page-links.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { BonusProgramModule } from '../loyalty-bonuses/program/bonus-program.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { ServiceWriteModule } from '../services/service-write/service-write.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { UserModule } from '../user/user.module.js';
import { MailingCampaignsController } from './controllers/mailing-campaigns.controller.js';
import { MailingSendsController } from './controllers/mailing-sends.controller.js';
import { MailingServiceIntervalsController } from './controllers/mailing-service-intervals.controller.js';
import { MailingsController } from './controllers/mailings.controller.js';
import { PublicMailingLinksController } from './controllers/public-mailing-links.controller.js';
import { MailingCampaignsCron } from './jobs/mailing-campaigns.cron.js';
import { MailingRetentionCron } from './jobs/mailing-retention.cron.js';
import { MailingScenariosCron } from './jobs/mailing-scenarios.cron.js';
import { MailingAudienceService } from './services/mailing-audience.service.js';
import { MailingBrandService } from './services/mailing-brand.service.js';
import { MailingCampaignRulesService } from './services/mailing-campaign-rules.service.js';
import { MailingCampaignSenderService } from './services/mailing-campaign-sender.service.js';
import { MailingCampaignsService } from './services/mailing-campaigns.service.js';
import { MailingDispatchService } from './services/mailing-dispatch.service.js';
import { MailingLinksService } from './services/mailing-links.service.js';
import { MailingOverviewService } from './services/mailing-overview.service.js';
import { MailingPromotionsService } from './services/mailing-promotions.service.js';
import { MailingRetentionService } from './services/mailing-retention.service.js';
import { MailingScenarioPassService } from './services/mailing-scenario-pass.service.js';
import { MailingScenariosService } from './services/mailing-scenarios.service.js';
import { MailingSendsService } from './services/mailing-sends.service.js';
import { MailingServiceIntervalsService } from './services/mailing-service-intervals.service.js';
import { MailingSettingsService } from './services/mailing-settings.service.js';
import { MailingStatsService } from './services/mailing-stats.service.js';
import { MailingTestService } from './services/mailing-test.service.js';
import { MailingUsageService } from './services/mailing-usage.service.js';

/**
 * «Рассылки и удержание» (docs/mailings-plan.md, docs/mailings-api.md): three automatic scenarios,
 * one-off mailings, the log and the report. Messages go through the SMS queue of client
 * notifications; other modules' data is read through their services. Only the admin panel reads this
 * module's usage; the booking page reads `MailingAvailabilityModule`.
 */
@Module({
  imports: [
    BookingPageLinksModule,
    BookingsAggregatesModule,
    BonusProgramModule,
    ClientNotificationsModule,
    ClientsModule,
    LocationModule,
    LoyaltyModule,
    PricingModule,
    ServiceCatalogModule,
    ServiceWriteModule,
    StaffModule,
    UserModule,
  ],
  controllers: [
    MailingsController,
    MailingServiceIntervalsController,
    MailingCampaignsController,
    MailingSendsController,
    PublicMailingLinksController,
  ],
  providers: [
    MailingAudienceService,
    MailingBrandService,
    MailingCampaignRulesService,
    MailingCampaignSenderService,
    MailingCampaignsService,
    MailingCampaignsCron,
    MailingDispatchService,
    MailingLinksService,
    MailingOverviewService,
    MailingPromotionsService,
    MailingRetentionCron,
    MailingRetentionService,
    MailingScenarioPassService,
    MailingScenariosCron,
    MailingScenariosService,
    MailingSendsService,
    MailingServiceIntervalsService,
    MailingSettingsService,
    MailingStatsService,
    MailingTestService,
    MailingUsageService,
  ],
  exports: [MailingAudienceService, MailingUsageService],
})
export class MailingsModule {}

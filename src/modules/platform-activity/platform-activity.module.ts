import { Module } from '@nestjs/common';
import { AssistantChatModule } from '../assistant-chat/assistant-chat.module.js';
import { AssistantToolsModule } from '../assistant-tools/assistant-tools.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { ClientBotModule } from '../client-bot/client-bot.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { LocationSetupModule } from '../location-setup/location-setup.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { MailingsModule } from '../mailings/mailings.module.js';
import { OrdersAggregatesModule } from '../orders/aggregates/orders-aggregates.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { PlatformActivityCron } from './jobs/platform-activity.cron.js';
import { PlatformActivityFacade } from './platform-activity.facade.js';
import { PlatformBrandsQuery } from './queries/platform-brands.query.js';
import { ActivityDaysService } from './services/activity-days.service.js';
import { BusinessStatesService } from './services/business-states.service.js';
import { FeatureDaysService } from './services/feature-days.service.js';
import { FeatureSourcesService } from './services/feature-sources.service.js';
import { PlatformActivityRefreshService } from './services/platform-activity-refresh.service.js';

/**
 * The work of businesses in the product for the admin panel (docs/admin-panel-tech-plan.md in crm-frontend):
 * activity and features by day, the stage of each business. Owns the `Platform*Daily` and
 * `PlatformBusinessState` tables; other data comes through the domain modules.
 */
@Module({
  imports: [
    AssistantChatModule,
    AssistantToolsModule,
    BookingsAggregatesModule,
    ClientBotModule,
    ClientNotificationsModule,
    InventoryModule,
    LocationSetupModule,
    LoyaltyModule,
    MailingsModule,
    OrdersAggregatesModule,
    PayrollModule,
    TelegramModule,
  ],
  providers: [
    ActivityDaysService,
    BusinessStatesService,
    FeatureDaysService,
    FeatureSourcesService,
    PlatformActivityCron,
    PlatformActivityFacade,
    PlatformActivityRefreshService,
    PlatformBrandsQuery,
  ],
  exports: [PlatformActivityFacade],
})
export class PlatformActivityModule {}

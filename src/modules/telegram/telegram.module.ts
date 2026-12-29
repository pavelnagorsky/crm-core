import { Module } from '@nestjs/common';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AccessModule } from '../access/access.module.js';
import { AiAllowanceModule } from '../ai-allowance/ai-allowance.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { LocationModule } from '../location/location.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { UserModule } from '../user/user.module.js';
import { TelegramBotController } from './controllers/telegram-bot.controller.js';
import { TelegramCardRefreshController } from './controllers/telegram-card-refresh.controller.js';
import { TelegramSupportController } from './controllers/telegram-support.controller.js';
import { UserTelegramController } from './controllers/user-telegram.controller.js';
import { TelegramCleanupCron } from './jobs/telegram-cleanup.cron.js';
import { TelegramAccessSweep } from './services/telegram-access-sweep.service.js';
import { TelegramCabinetLinks } from './services/telegram-cabinet-links.service.js';
import { TelegramCardBuilders } from './services/telegram-card-builders.service.js';
import { TelegramCardQueueService } from './services/telegram-card-queue.service.js';
import { TelegramCardSender } from './services/telegram-card-sender.service.js';
import { TelegramCardsService } from './services/telegram-cards.service.js';
import { TelegramChatAccess } from './services/telegram-chat-access.service.js';
import { TelegramConnectService } from './services/telegram-connect.service.js';
import { TelegramLinksService } from './services/telegram-links.service.js';
import { TelegramOutboxClient } from './services/telegram-outbox.client.js';
import { TelegramSessionService } from './services/telegram-session.service.js';
import { TelegramSettings } from './services/telegram-settings.service.js';
import { TelegramCardUsageService } from './services/telegram-card-usage.service.js';
import { TelegramSupportService } from './services/telegram-support.service.js';

/**
 * The Telegram bot of the team (docs/telegram-bot-api.md): links of people, sign-in of the bot, cards and their
 * sending. Knows nothing about notifications and bookings: owners of a card kind register a builder.
 */
@Module({
  imports: [
    AccessModule,
    AiAllowanceModule,
    BillingCoreModule,
    BrandModule,
    JobQueueModule,
    LocationModule,
    NotificationsModule,
    StaffModule,
    UserModule,
  ],
  controllers: [
    UserTelegramController,
    TelegramBotController,
    TelegramCardRefreshController,
    TelegramSupportController,
  ],
  providers: [
    TelegramSettings,
    TelegramCabinetLinks,
    TelegramLinksService,
    TelegramConnectService,
    TelegramSessionService,
    TelegramSupportService,
    TelegramCardBuilders,
    TelegramOutboxClient,
    TelegramCardSender,
    TelegramCardQueueService,
    TelegramCardsService,
    TelegramAccessSweep,
    TelegramChatAccess,
    TelegramCleanupCron,
    TelegramCardUsageService,
  ],
  exports: [
    TelegramCardsService,
    TelegramChatAccess,
    TelegramCabinetLinks,
    // The bots of salons are created in this bot (docs/client-bot-api.md).
    TelegramSettings,
    TelegramLinksService,
    TelegramConnectService,
    TelegramCardUsageService,
  ],
})
export class TelegramModule {}

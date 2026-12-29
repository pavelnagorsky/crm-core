import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { raw } from 'express';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AccessModule } from '../access/access.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { DomainEventsModule } from '../domain-events/domain-events.module.js';
import { FilesModule } from '../files/files.module.js';
import { LocationModule } from '../location/location.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { UserModule } from '../user/user.module.js';
import { BotStateBuilder } from './builders/bot-state.builder.js';
import { ReadyScreenBuilder } from './builders/ready-screen.builder.js';
import { PHOTO_MAX_BYTES } from './constants/client-bot.constants.js';
import { AdminClientBotsController } from './controllers/admin-client-bots.controller.js';
import { ClientBotCreationController } from './controllers/client-bot-creation.controller.js';
import { ClientBotProcessController } from './controllers/client-bot-process.controller.js';
import { ClientBotController } from './controllers/client-bot.controller.js';
import { ClientBotCleanupCron } from './jobs/client-bot-cleanup.cron.js';
import { ClientBotLivenessCron } from './jobs/client-bot-liveness.cron.js';
import { AdminClientBots } from './services/admin-client-bots.service.js';
import { ClientBotAccesses } from './services/client-bot-accesses.service.js';
import { ClientBotChats } from './services/client-bot-chats.service.js';
import { ClientBotConfig } from './services/client-bot-config.service.js';
import { ClientBotCreations } from './services/client-bot-creations.service.js';
import { ClientBotHealth } from './services/client-bot-health.service.js';
import { ClientBotHistory } from './services/client-bot-history.service.js';
import { ClientBotLinks } from './services/client-bot-links.service.js';
import { ClientBotLookService } from './services/client-bot-look.service.js';
import { ClientBotMessageQueue } from './services/client-bot-message-queue.service.js';
import { ClientBotMessages } from './services/client-bot-messages.service.js';
import { ClientBotPageCodes } from './services/client-bot-page-codes.service.js';
import { ClientBotPhones } from './services/client-bot-phones.service.js';
import { ClientBotPhotos } from './services/client-bot-photos.service.js';
import { ClientBotProcessClient } from './services/client-bot-process.client.js';
import { ClientBotQuestions } from './services/client-bot-questions.service.js';
import { ClientBotRegistry } from './services/client-bot-registry.service.js';
import { ClientBotSender } from './services/client-bot-sender.service.js';
import { ClientBotSettingsService } from './services/client-bot-settings.service.js';
import { ClientBotSetupJobs } from './services/client-bot-setup-jobs.service.js';
import { ClientBotSetupService } from './services/client-bot-setup.service.js';
import { ClientBotStateService } from './services/client-bot-state.service.js';
import { ClientBotTokens } from './services/client-bot-tokens.service.js';
import { ClientBotUpdates } from './services/client-bot-updates.service.js';
import { ClientBotWords } from './services/client-bot-words.service.js';
import { ClientBots } from './services/client-bots.service.js';
import { ManagedTokensClient } from './services/managed-tokens.client.js';
import { ClientBotBrandSubscriber } from './subscribers/client-bot-brand.subscriber.js';
import { ClientBotUsageService } from './services/client-bot-usage.service.js';

/**
 * Bots of salons for their clients (docs/client-bot-api.md): bots and their tokens, people, phones, links, messages.
 * Knows nothing of bookings and of the AI: they register builders of screens and handlers of steps.
 */
@Module({
  imports: [
    AccessModule,
    BrandModule,
    DomainEventsModule,
    FilesModule,
    JobQueueModule,
    LocationModule,
    TelegramModule,
    UserModule,
  ],
  controllers: [
    AdminClientBotsController,
    ClientBotController,
    ClientBotCreationController,
    ClientBotProcessController,
  ],
  providers: [
    AdminClientBots,
    BotStateBuilder,
    ClientBotAccesses,
    ClientBotBrandSubscriber,
    ClientBotChats,
    ClientBotCleanupCron,
    ClientBotConfig,
    ClientBotCreations,
    ClientBotHealth,
    ClientBotHistory,
    ClientBotLinks,
    ClientBotLivenessCron,
    ClientBotLookService,
    ClientBotMessageQueue,
    ClientBotMessages,
    ClientBotPageCodes,
    ClientBotPhones,
    ClientBotPhotos,
    ClientBotProcessClient,
    ClientBotQuestions,
    ClientBotRegistry,
    ClientBots,
    ClientBotSender,
    ClientBotSettingsService,
    ClientBotSetupJobs,
    ClientBotSetupService,
    ClientBotStateService,
    ClientBotTokens,
    ClientBotUpdates,
    ClientBotWords,
    ManagedTokensClient,
    ReadyScreenBuilder,
    ClientBotUsageService,
  ],
  exports: [
    ClientBotChats,
    ClientBotConfig,
    ClientBotHistory,
    ClientBotLinks,
    ClientBotMessages,
    ClientBotPageCodes,
    ClientBotPhones,
    ClientBotPhotos,
    ClientBotProcessClient,
    ClientBotQuestions,
    ClientBotAccesses,
    ClientBotRegistry,
    ClientBots,
    ClientBotSettingsService,
    ClientBotWords,
    ClientBotUsageService,
  ],
})
export class ClientBotModule implements NestModule {
  /** The process sends a photo as it is, not as a form. */
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(raw({ type: 'image/jpeg', limit: PHOTO_MAX_BYTES }))
      .forRoutes({
        path: 'client-bot/photos/:botId',
        method: RequestMethod.POST,
      });
  }
}

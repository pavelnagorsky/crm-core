import { Module } from '@nestjs/common';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { RateLimitModule } from '../../shared/rate-limit/rate-limit.module.js';
import { AccessModule } from '../access/access.module.js';
import { AiAllowanceModule } from '../ai-allowance/ai-allowance.module.js';
import { AssistantToolsModule } from '../assistant-tools/assistant-tools.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { LocationModule } from '../location/location.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { UserModule } from '../user/user.module.js';
import { AiUsageController } from './controllers/ai-usage.controller.js';
import { AssistantActionsController } from './controllers/assistant-actions.controller.js';
import { AssistantChatController } from './controllers/assistant-chat.controller.js';
import { AssistantChatCron } from './jobs/assistant-chat.cron.js';
import { AiModelModule } from '../ai-model/ai-model.module.js';
import { AssistantActionsService } from './services/assistant-actions.service.js';
import { AssistantAskService } from './services/assistant-ask.service.js';
import { AssistantContextService } from './services/assistant-context.service.js';
import { AssistantOpenedService } from './services/assistant-opened.service.js';
import { AssistantPagesService } from './services/assistant-pages.service.js';
import { AssistantDialogService } from './services/assistant-dialog.service.js';
import { AssistantQueueService } from './services/assistant-queue.service.js';
import { AssistantReadyQuestionsService } from './services/assistant-ready-questions.service.js';
import { AssistantRequestsService } from './services/assistant-requests.service.js';
import { AssistantUsageService } from './services/assistant-usage.service.js';
import { AssistantWorkerService } from './services/assistant-worker.service.js';
import { AssistantCardBuilder } from './telegram/assistant-card.builder.js';
import { AssistantTelegramService } from './telegram/assistant-telegram.service.js';
import { AssistantRequestUsageService } from './services/assistant-request-usage.service.js';

/**
 * The AI of Klendo that answers people of the team in Telegram: questions, the model behind an abstraction, tools with
 * the rights of the person. The channel only brings a question and shows the end of it.
 */
@Module({
  imports: [
    AccessModule,
    AiAllowanceModule,
    AiModelModule,
    BillingCoreModule,
    AssistantToolsModule,
    BrandModule,
    JobQueueModule,
    LocationModule,
    RateLimitModule,
    ReviewsModule,
    TelegramModule,
    UserModule,
  ],
  controllers: [
    AssistantChatController,
    AssistantActionsController,
    AiUsageController,
  ],
  providers: [
    AssistantActionsService,
    AssistantAskService,
    AssistantContextService,
    AssistantDialogService,
    AssistantOpenedService,
    AssistantPagesService,
    AssistantQueueService,
    AssistantReadyQuestionsService,
    AssistantRequestsService,
    AssistantUsageService,
    AssistantWorkerService,
    AssistantCardBuilder,
    AssistantTelegramService,
    AssistantChatCron,
    AssistantRequestUsageService,
  ],
  exports: [AssistantRequestUsageService],
})
export class AssistantChatModule {}

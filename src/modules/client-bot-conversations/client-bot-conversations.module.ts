import { Module } from '@nestjs/common';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AccessModule } from '../access/access.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { ClientBotModule } from '../client-bot/client-bot.module.js';
import { ClientBotBookingModule } from '../client-bot-booking/client-bot-booking.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { DomainEventsModule } from '../domain-events/domain-events.module.js';
import { LocationModule } from '../location/location.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { UserModule } from '../user/user.module.js';
import { StaffAnswerBuilder } from './builders/staff-answer.builder.js';
import { ClientBotConnectionsController } from './controllers/client-bot-connections.controller.js';
import { ClientBotSummariesController } from './controllers/client-bot-summaries.controller.js';
import { ClientDialogsController } from './controllers/client-dialogs.controller.js';
import { TelegramQuestionsController } from './controllers/telegram-questions.controller.js';
import { AdminHandler } from './handlers/admin.handler.js';
import { AskChangeHandler } from './handlers/ask-change.handler.js';
import { PhotoHandler } from './handlers/photo.handler.js';
import { ConversationTimersCron } from './jobs/conversation-timers.cron.js';
import { ConversationsCleanupCron } from './jobs/conversations-cleanup.cron.js';
import { ClientBotConnections } from './services/client-bot-connections.service.js';
import { ClientBotSummaries } from './services/client-bot-summaries.service.js';
import { ClientConversations } from './services/client-conversations.service.js';
import { ClientDialogs } from './services/client-dialogs.service.js';
import { ClientPeople } from './services/client-people.service.js';
import { ConversationStore } from './services/conversation-store.service.js';
import { ConversationTimerQueue } from './services/conversation-timer-queue.service.js';
import { ConversationTimers } from './services/conversation-timers.service.js';
import { DialogChats } from './services/dialog-chats.service.js';
import { DialogGuests } from './services/dialog-guests.service.js';
import { QuestionCards } from './services/question-cards.service.js';
import { QuestionNotices } from './services/question-notices.service.js';
import { ReplyPrompts } from './services/reply-prompts.service.js';
import { StaffConversations } from './services/staff-conversations.service.js';
import { StaffNames } from './services/staff-names.service.js';
import { TelegramQuestions } from './services/telegram-questions.service.js';
import { WaitingQuestions } from './services/waiting-questions.service.js';
import { WordsLeft } from './services/words-left.service.js';
import { WorkSchedules } from './services/work-schedules.service.js';
import { ConversationEventsSubscriber } from './subscribers/conversation-events.subscriber.js';

/** Talks of clients of the bots with people of the salon: in the bot of the team and in the cabinet. Knows nothing of the AI. */
@Module({
  imports: [
    AccessModule,
    BillingCoreModule,
    BookingsAggregatesModule,
    BookingsModule,
    BrandModule,
    ClientBotBookingModule,
    ClientBotModule,
    ClientsModule,
    DomainEventsModule,
    JobQueueModule,
    LocationModule,
    TelegramModule,
    UserModule,
  ],
  controllers: [
    ClientBotConnectionsController,
    ClientBotSummariesController,
    ClientDialogsController,
    TelegramQuestionsController,
  ],
  providers: [
    AdminHandler,
    AskChangeHandler,
    ClientBotConnections,
    ClientBotSummaries,
    ClientConversations,
    ClientDialogs,
    ClientPeople,
    ConversationEventsSubscriber,
    ConversationStore,
    ConversationTimerQueue,
    ConversationTimers,
    ConversationTimersCron,
    ConversationsCleanupCron,
    DialogChats,
    DialogGuests,
    PhotoHandler,
    QuestionCards,
    QuestionNotices,
    ReplyPrompts,
    StaffAnswerBuilder,
    StaffConversations,
    StaffNames,
    TelegramQuestions,
    WaitingQuestions,
    WordsLeft,
    WorkSchedules,
  ],
  exports: [ClientConversations, WaitingQuestions],
})
export class ClientBotConversationsModule {}

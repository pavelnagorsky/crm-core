import { Module } from '@nestjs/common';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AiAllowanceModule } from '../ai-allowance/ai-allowance.module.js';
import { AiModelModule } from '../ai-model/ai-model.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { ClientBotModule } from '../client-bot/client-bot.module.js';
import { ClientBotBookingModule } from '../client-bot-booking/client-bot-booking.module.js';
import { ClientBotConversationsModule } from '../client-bot-conversations/client-bot-conversations.module.js';
import { LocationModule } from '../location/location.module.js';
import { DialogChoiceHandler } from './handlers/dialog-choice.handler.js';
import { OtherHandler } from './handlers/other.handler.js';
import { TextHandler } from './handlers/text.handler.js';
import { ClientDialogsCron } from './jobs/client-dialogs.cron.js';
import { DialogSessions } from './services/dialog-sessions.service.js';
import { DialogAnswerer } from './services/dialog-answerer.service.js';
import { DialogContexts } from './services/dialog-context.service.js';
import { DialogGate } from './services/dialog-gate.service.js';
import { DialogIntake } from './services/dialog-intake.service.js';
import { DialogQueue } from './services/dialog-queue.service.js';
import { DialogRequests } from './services/dialog-requests.service.js';
import { DialogSignals } from './services/dialog-signals.service.js';
import { DialogTalk } from './services/dialog-talk.service.js';
import { DialogTools } from './services/dialog-tools.service.js';
import { DialogTurns } from './services/dialog-turns.service.js';
import { DialogWords } from './services/dialog-words.service.js';
import { DialogWorker } from './services/dialog-worker.service.js';
import { DialogsSource } from './services/dialogs-source.service.js';
import { ReplyVerifier } from './services/reply-verifier.service.js';
import { SalonFactsService } from './services/salon-facts.service.js';
import { PersonMutedSubscriber } from './subscribers/person-muted.subscriber.js';
import { BookVisitTool } from './tools/book-visit.tool.js';
import { CallAdminTool } from './tools/call-admin.tool.js';
import { CancelBookingTool } from './tools/cancel-booking.tool.js';
import { ChangeLocationTool } from './tools/change-location.tool.js';
import { FindServicesTool } from './tools/find-services.tool.js';
import { LastVisitTool } from './tools/last-visit.tool.js';
import { MoveBookingTool } from './tools/move-booking.tool.js';
import { MyBookingsTool } from './tools/my-bookings.tool.js';
import { OffTopicTool } from './tools/off-topic.tool.js';
import { OfferChoicesTool } from './tools/offer-choices.tool.js';

/** The AI that talks to clients in the bots of salons: understands plain words and shows buttons, changes nothing. */
@Module({
  imports: [
    AiAllowanceModule,
    AiModelModule,
    BookingsModule,
    BrandModule,
    ClientBotBookingModule,
    ClientBotConversationsModule,
    ClientBotModule,
    JobQueueModule,
    LocationModule,
  ],
  providers: [
    BookVisitTool,
    CallAdminTool,
    CancelBookingTool,
    ChangeLocationTool,
    DialogSessions,
    ClientDialogsCron,
    DialogAnswerer,
    DialogChoiceHandler,
    DialogContexts,
    DialogGate,
    DialogIntake,
    DialogQueue,
    DialogRequests,
    DialogSignals,
    DialogsSource,
    DialogTalk,
    DialogTools,
    DialogTurns,
    DialogWords,
    DialogWorker,
    PersonMutedSubscriber,
    FindServicesTool,
    LastVisitTool,
    MoveBookingTool,
    MyBookingsTool,
    OfferChoicesTool,
    OffTopicTool,
    OtherHandler,
    ReplyVerifier,
    SalonFactsService,
    TextHandler,
  ],
})
export class ClientBotDialogsModule {}

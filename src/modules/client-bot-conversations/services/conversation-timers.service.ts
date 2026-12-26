import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ClientBotConversation,
  ClientBotConversationStatus,
  Prisma,
} from '@prisma/client';
import { subMinutes } from 'date-fns';
import { Job } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { ensureQueue } from '../../../shared/queue/ensure-queue.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotMessageKind } from '../../client-bot/enums/client-bot-message-kind.enum.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotConfig } from '../../client-bot/services/client-bot-config.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { BotPlaces } from '../../client-bot-booking/services/bot-places.service.js';
import {
  CONVERSATION_TIMER_CONCURRENCY,
  CONVERSATION_TIMER_QUEUE,
  CONVERSATION_TIMER_QUEUE_OPTIONS,
  OVERDUE_MINUTES,
} from '../constants/conversation-queue.constants.js';
import { ConversationTimer } from '../enums/conversation-timer.enum.js';
import { ConversationChange } from '../interfaces/conversation-change.type.js';
import { ConversationTimerJob } from '../interfaces/conversation-timer-job.interface.js';
import { callSalonScreen, noAnswerScreen } from '../rules/client-words.js';
import {
  backToWaiting,
  closed,
  nextStep,
} from '../rules/conversation-rules.js';
import { ConversationStore } from './conversation-store.service.js';
import { ConversationTimerQueue } from './conversation-timer-queue.service.js';
import { QuestionNotices } from './question-notices.service.js';
import { WordsLeft } from './words-left.service.js';
import { WorkSchedules } from './work-schedules.service.js';

const { HUMAN, WAITING } = ClientBotConversationStatus;

/** What the time does to conversations. A job looks at the state again: somebody may have written since. */
@Injectable()
export class ConversationTimers implements OnApplicationBootstrap {
  private readonly logger = new Logger(ConversationTimers.name);
  private readonly isWorker: boolean;

  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly queue: ConversationTimerQueue,
    private readonly store: ConversationStore,
    private readonly schedules: WorkSchedules,
    private readonly notices: QuestionNotices,
    private readonly chats: ClientBotChats,
    private readonly messages: ClientBotMessages,
    private readonly registry: ClientBotRegistry,
    private readonly places: BotPlaces,
    private readonly billing: BillingFacade,
    private readonly bots: ClientBotConfig,
    private readonly words: WordsLeft,
    config: ConfigService,
  ) {
    this.isWorker =
      bots.enabled && runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.bots.enabled) return;
    await this.jobQueue.onReady(async (boss) => {
      await ensureQueue(
        boss,
        CONVERSATION_TIMER_QUEUE,
        CONVERSATION_TIMER_QUEUE_OPTIONS,
      );
      if (!this.isWorker) return;
      await boss.work(
        CONVERSATION_TIMER_QUEUE,
        { localConcurrency: CONVERSATION_TIMER_CONCURRENCY },
        async ([job]: Job<ConversationTimerJob>[]) => this.run(job.data),
      );
    });
  }

  async run(job: ConversationTimerJob, now = new Date()): Promise<void> {
    const conversation = await this.store.find(job.conversationId);
    if (conversation?.version !== job.version) return;
    const chat = await this.chats.findById(conversation.chatId);
    const step = nextStep(
      conversation,
      await this.schedules.of(conversation.locationId),
    );
    if (!chat || !step) return;
    if (await this.billing.isBrandBlocked(chat.bot.brandId, now))
      return this.closeUnpaid(conversation, chat, now);
    if (chat.mutedAt) {
      await this.move(conversation, closed(now));
      return;
    }
    // The working hours have changed meanwhile.
    if (step.at > now) return this.queue.send(job, step.at);
    this.logger.log(
      `conversation timer: conversationId=${conversation.id} timer=${step.timer} status=${conversation.status}`,
    );
    switch (step.timer) {
      case ConversationTimer.REMIND:
        await this.move(conversation, { remindedAt: now }, (tx, changed) =>
          this.notices.tellTeam(changed, chat, true, tx),
        );
        return;
      case ConversationTimer.GIVE_PHONE:
        await this.givePhone(
          conversation,
          chat,
          { ...backToWaiting(), releasedAt: now },
          noAnswerScreen,
          now,
        );
        break;
      case ConversationTimer.END_LEAD:
        await this.move(conversation, backToWaiting(), async (tx, changed) => {
          await this.words.giveBack(changed, now, tx);
          // Whoever led the talk has not answered, the rest may not have heard of it at all.
          if (!changed.remindedAt)
            await this.notices.tellTeam(changed, chat, false, tx);
        });
        break;
      case ConversationTimer.CLOSE:
        await this.move(conversation, closed(now));
        return;
    }
    if (conversation.status === HUMAN)
      await this.registry.resumeDialog(chat.id);
  }

  /** Jobs that were lost: a repeated one finds the version changed and does nothing. */
  async requeueOverdue(now = new Date()): Promise<number> {
    if (!this.bots.enabled) return 0;
    const conversations = await this.store.timed();
    const schedules = await this.schedules.byLocation(
      conversations.map(({ locationId }) => locationId),
    );
    const overdue = conversations.filter((conversation) => {
      const step = nextStep(
        conversation,
        schedules.get(conversation.locationId)!,
      );
      return step && step.at < subMinutes(now, OVERDUE_MINUTES);
    });
    for (const { id: conversationId, version } of overdue)
      await this.queue.send({ conversationId, version }, now);
    return overdue.length;
  }

  /** The business is closed for not paying: whoever waits for a person gets the phone of the salon. */
  async closeUnpaid(
    conversation: ClientBotConversation,
    chat: ClientBotChatWithBot,
    now = new Date(),
  ): Promise<void> {
    if (conversation.waitingSince)
      await this.givePhone(
        conversation,
        chat,
        closed(now),
        callSalonScreen,
        now,
      );
    else await this.move(conversation, closed(now));
  }

  private async givePhone(
    conversation: ClientBotConversation,
    chat: ClientBotChatWithBot,
    change: ConversationChange,
    words: (phone: string | null) => ClientScreen,
    now: Date,
  ): Promise<void> {
    const phone = await this.places.phoneOf(
      chat.bot.brandId,
      conversation.locationId,
    );
    const screen = words(phone);
    const sent: { id?: string | null } = {};
    await this.move(conversation, change, async (tx, changed) => {
      if (conversation.status === HUMAN && changed.status === WAITING)
        await this.words.giveBack(changed, now, tx);
      sent.id = await this.messages.queue(
        {
          chatId: chat.id,
          kind: ClientBotMessageKind.ANSWER,
          payload: { screen: screen as unknown as Prisma.InputJsonObject },
        },
        tx,
      );
    });
    if (sent.id) await this.messages.deliver(sent.id);
  }

  /** Nothing happens when somebody has written since the job looked. */
  private move(
    { id, version }: ClientBotConversation,
    change: ConversationChange,
    within?: Parameters<ConversationStore['change']>[2],
  ): Promise<ClientBotConversation | null> {
    return this.store.change(
      id,
      (state) => (state.version === version ? change : null),
      within,
    );
  }
}

import { Injectable } from '@nestjs/common';
import {
  ClientBotConversation,
  ClientBotConversationStatus,
  Prisma,
} from '@prisma/client';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import {
  CHANGE_ATTEMPTS,
  CONVERSATION_RETENTION_DAYS,
  GUEST_QUESTIONS_PER_DAY,
} from '../constants/conversation.constants.js';
import { ConversationChange } from '../interfaces/conversation-change.type.js';
import { NewConversation } from '../interfaces/new-conversation.interface.js';
import { WorkSchedule } from '../interfaces/work-schedule.interface.js';
import { nextStep } from '../rules/conversation-rules.js';
import { OPEN_CONVERSATION } from '../rules/dialog-where.js';
import { ConversationTimerQueue } from './conversation-timer-queue.service.js';
import { WorkSchedules } from './work-schedules.service.js';

type Tx = Prisma.TransactionClient;
type Decide = (
  conversation: ClientBotConversation,
  schedule: WorkSchedule,
) => ConversationChange | null;
type Within = (tx: Tx, conversation: ClientBotConversation) => Promise<unknown>;

/**
 * Talks of clients with people of the salon. Owns ClientBotConversation: at most one open per chat, every change counts
 * its version up, sets the next timer and redraws the cards of the team in the same transaction.
 */
@Injectable()
export class ConversationStore {
  constructor(
    private readonly db: DatabaseService,
    private readonly schedules: WorkSchedules,
    private readonly timers: ConversationTimerQueue,
    private readonly cards: TelegramCardsService,
  ) {}

  find(id: string): Promise<ClientBotConversation | null> {
    return this.db.clientBotConversation.findUnique({ where: { id } });
  }

  findOpen(chatId: string): Promise<ClientBotConversation | null> {
    return this.db.clientBotConversation.findFirst({
      where: { chatId, ...OPEN_CONVERSATION },
    });
  }

  /** Open ones by chat id. */
  async openOf(chatIds: string[]): Promise<Map<string, ClientBotConversation>> {
    if (!chatIds.length) return new Map();
    const rows = await this.db.clientBotConversation.findMany({
      where: { chatId: { in: chatIds }, ...OPEN_CONVERSATION },
    });
    return new Map(rows.map((row) => [row.chatId, row]));
  }

  openOfBrand(brandId: string): Promise<ClientBotConversation[]> {
    return this.db.clientBotConversation.findMany({
      where: { ...OPEN_CONVERSATION, chat: { bot: { brandId } } },
    });
  }

  openOfBot(botId: string): Promise<ClientBotConversation[]> {
    return this.db.clientBotConversation.findMany({
      where: { ...OPEN_CONVERSATION, chat: { botId } },
    });
  }

  /** Open ones the time can still change. */
  timed(): Promise<ClientBotConversation[]> {
    return this.db.clientBotConversation.findMany({
      where: {
        OR: [
          { status: ClientBotConversationStatus.HUMAN },
          {
            status: ClientBotConversationStatus.WAITING,
            OR: [{ remindedAt: null }, { releasedAt: null }],
          },
        ],
      },
    });
  }

  /** People without a confirmed phone have asked enough today. */
  async isGuestLimit(
    brandId: string,
    now: Date,
    db: Tx = this.db,
  ): Promise<boolean> {
    const count = await db.clientBotConversation.count({
      where: {
        createdAt: { gt: subDays(now, 1) },
        chat: { phone: null, bot: { brandId } },
      },
    });
    return count >= GUEST_QUESTIONS_PER_DAY;
  }

  /** Null: the chat has an open one already. `LIMIT`: too many questions of people without a phone. */
  async open(
    { guestOf, now, ...data }: NewConversation,
    within: Within,
  ): Promise<ClientBotConversation | 'LIMIT' | null> {
    const schedule = await this.schedules.of(data.locationId);
    const create = async (tx: Tx) => {
      if (guestOf) {
        await AdvisoryLock.xact(tx, 'client-bot-guest-questions', guestOf);
        if (await this.isGuestLimit(guestOf, now, tx)) return 'LIMIT';
      }
      const [created] = await tx.clientBotConversation.createManyAndReturn({
        data: [data],
        skipDuplicates: true,
      });
      if (!created) return null;
      await within(tx, created);
      await this.setTimer(created, schedule, tx);
      return created;
    };
    return withTransactionRetry('client-conversation.open', () =>
      this.db.$transaction(create),
    );
  }

  /**
   * `decide` sees the current state and runs again when somebody was faster. Null: nothing has changed, the conversation
   * is closed or gone.
   */
  async change(
    id: string,
    decide: Decide,
    within: Within = () => Promise.resolve(),
  ): Promise<ClientBotConversation | null> {
    for (let attempt = 1; attempt <= CHANGE_ATTEMPTS; attempt++) {
      const current = await this.find(id);
      if (!current || current.status === ClientBotConversationStatus.CLOSED)
        return null;
      const schedule = await this.schedules.of(current.locationId);
      const change = decide(current, schedule);
      if (!change) return null;
      const write = async (tx: Tx) => {
        const [updated] = await tx.clientBotConversation.updateManyAndReturn({
          where: { id, version: current.version },
          data: { ...change, version: { increment: 1 } },
        });
        if (!updated) return null;
        await within(tx, updated);
        await this.setTimer(updated, schedule, tx);
        await this.redraw(id, tx);
        return updated;
      };
      const changed = await withTransactionRetry(
        'client-conversation.change',
        () => this.db.$transaction(write),
      );
      if (changed) return changed;
    }
    throw new Error(`conversation keeps changing: conversationId=${id}`);
  }

  /** The words of the client have changed: the cards of the team show them. */
  async redraw(id: string, tx: Tx = this.db): Promise<void> {
    await this.cards.refreshSource(TelegramCardKind.CLIENT_QUESTION, id, tx);
  }

  /** Of those nobody has said anything in: a long talk stays with its messages. */
  async deleteOld(now = new Date()): Promise<number> {
    const before = { lt: subDays(now, CONVERSATION_RETENTION_DAYS) };
    const { count } = await this.db.clientBotConversation.deleteMany({
      where: {
        createdAt: before,
        OR: [
          { closedAt: before },
          {
            ...OPEN_CONVERSATION,
            chat: { lastMessageAt: before },
            OR: [{ lastStaffAt: null }, { lastStaffAt: before }],
          },
        ],
      },
    });
    return count;
  }

  private async setTimer(
    conversation: ClientBotConversation,
    schedule: WorkSchedule,
    tx: Tx,
  ): Promise<void> {
    const step = nextStep(conversation, schedule);
    const { id: conversationId, version } = conversation;
    if (step) await this.timers.send({ conversationId, version }, step.at, tx);
  }
}

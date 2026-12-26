import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ClientBotConversation,
  ClientBotConversationStatus,
  Prisma,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotQuestions } from '../../client-bot/services/client-bot-questions.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { BotPlaces } from '../../client-bot-booking/services/bot-places.service.js';
import { RepeatedAnswerError } from '../errors/repeated-answer.error.js';
import {
  CHANGE_ATTEMPTS,
  STAFF_ANSWER_KIND,
} from '../constants/conversation.constants.js';
import { StaffAnswer } from '../interfaces/staff-answer.interface.js';
import { noAnswerScreen } from '../rules/client-words.js';
import {
  afterStaffReply,
  afterTake,
  closed,
  otherLeader,
  stillWaits,
} from '../rules/conversation-rules.js';
import { unreachableBy } from '../rules/unreachable.js';
import { ConversationStore } from './conversation-store.service.js';
import { QuestionNotices } from './question-notices.service.js';
import { StaffNames } from './staff-names.service.js';
import { WordsLeft } from './words-left.service.js';

const { HUMAN } = ClientBotConversationStatus;

/** What a person of the salon does in the talk with a client. Rights are checked by whoever calls. */
@Injectable()
export class StaffConversations {
  constructor(
    private readonly store: ConversationStore,
    private readonly messages: ClientBotMessages,
    private readonly registry: ClientBotRegistry,
    private readonly names: StaffNames,
    private readonly questions: ClientBotQuestions,
    private readonly words: WordsLeft,
    private readonly chats: ClientBotChats,
    private readonly places: BotPlaces,
    private readonly notices: QuestionNotices,
  ) {}

  /** The first answer takes the talk; one from the cabinet may also start it. */
  async reply(
    chat: ClientBotChatWithBot,
    answer: StaffAnswer,
    now = new Date(),
  ): Promise<void> {
    // Somebody else may lead the talk by now.
    if (await this.isTaken(answer.userId, answer.externalId)) return;
    this.assertReachable(chat);
    try {
      await this.send(chat, answer, now);
    } catch (error) {
      if (!(error instanceof RepeatedAnswerError)) throw error;
    }
  }

  /** The answer came again. */
  isTaken(userId: string, externalId: string): Promise<boolean> {
    return this.messages.isQueued(answerKey(userId, externalId));
  }

  private async send(
    chat: ClientBotChatWithBot,
    { userId, lines, photoKey, takeOver, locationId, externalId }: StaffAnswer,
    now: Date,
  ): Promise<void> {
    const sent: { id?: string } = {};
    const queue = async (tx: Prisma.TransactionClient) => {
      await this.questions.drop(chat.id, tx);
      const id = await this.messages.queue(
        {
          chatId: chat.id,
          kind: STAFF_ANSWER_KIND,
          payload: { lines: lines as unknown as Prisma.InputJsonValue },
          photoKey,
          staffUserId: userId,
          dedupeKey: answerKey(userId, externalId),
        },
        tx,
        now,
      );
      if (!id) throw new RepeatedAnswerError();
      sent.id = id;
    };
    for (let attempt = 1; !sent.id && attempt <= CHANGE_ATTEMPTS; attempt++) {
      const open = await this.store.findOpen(chat.id);
      if (open)
        await this.change(
          open,
          userId,
          takeOver,
          () => afterStaffReply(userId, now),
          queue,
          now,
        );
      else
        await this.store.open(
          {
            chatId: chat.id,
            locationId,
            status: HUMAN,
            staffUserId: userId,
            lastStaffAt: now,
            now,
          },
          queue,
        );
    }
    if (!sent.id)
      throw new Error(`answer of the salon is not sent: chatId=${chat.id}`);
    await this.messages.deliver(sent.id);
  }

  /** Telegram has not taken the answer: the client still waits, and whoever wrote it hears so. */
  async undelivered(messageId: string, now = new Date()): Promise<void> {
    const message = await this.messages.find(messageId);
    const chat = message && (await this.chats.findById(message.chatId));
    // Nothing reaches a person who has stopped the bot.
    if (!chat || chat.mutedAt || unreachableBy(chat)) return;
    const open = await this.store.findOpen(chat.id);
    if (!open) return;
    await this.store.change(
      open.id,
      (state) =>
        state.staffUserId === message.staffUserId
          ? stillWaits(state, now)
          : null,
      (tx, conversation) =>
        this.notices.tellLeader(conversation, chat, now, tx),
    );
  }

  /** «Подхватить». */
  async take(
    { id, chatId }: ClientBotConversation,
    userId: string,
    now = new Date(),
  ): Promise<void> {
    await this.store.change(
      id,
      ({ status, staffUserId }) =>
        status === HUMAN && staffUserId === userId
          ? null
          : afterTake(userId, now),
      (tx) => this.questions.drop(chatId, tx),
    );
  }

  /** «Вернуть боту»: it answers what the person has not. When it cannot, the client hears that nobody has answered. */
  async release(
    open: ClientBotConversation,
    userId: string,
    now = new Date(),
  ): Promise<void> {
    const chat = open.waitingSince
      ? await this.chats.findById(open.chatId)
      : null;
    const phone =
      chat && (await this.places.phoneOf(chat.bot.brandId, open.locationId));
    const noAnswer = await this.messages.draftOf(open.chatId, {
      screen: noAnswerScreen(phone),
    });
    let noAnswerId = null as string | null;
    const isReleased = await this.change(
      open,
      userId,
      false,
      ({ status }) =>
        status === HUMAN ? { ...closed(now), releasedAt: now } : null,
      async (tx, conversation) => {
        noAnswerId = null;
        const isLeft = await this.words.giveBack(conversation, now, tx);
        if (!isLeft && conversation.waitingSince)
          noAnswerId = await this.messages.queue(noAnswer, tx, now);
      },
      now,
    );
    if (noAnswerId) await this.messages.deliver(noAnswerId);
    if (isReleased) await this.registry.resumeDialog(open.chatId);
  }

  /** «Закрыть вопрос»: nobody has to answer it any more. */
  async close(
    open: ClientBotConversation,
    userId: string,
    now = new Date(),
  ): Promise<void> {
    await this.change(
      open,
      userId,
      false,
      () => closed(now),
      (tx, { staffUserId }) =>
        staffUserId ? this.questions.drop(open.chatId, tx) : Promise.resolve(),
      now,
    );
  }

  /** 409 with the name when somebody else leads the talk. False: there is nothing to change any more. */
  private async change(
    { id }: ClientBotConversation,
    userId: string,
    takeOver: boolean,
    decide: Parameters<ConversationStore['change']>[1],
    within: Parameters<ConversationStore['change']>[2],
    now: Date,
  ): Promise<boolean> {
    let leader = null as string | null;
    const changed = await this.store.change(
      id,
      (state, schedule) => {
        leader = takeOver ? null : otherLeader(state, schedule, userId, now);
        return leader ? null : decide(state, schedule);
      },
      within,
    );
    if (leader)
      throw new AppException(
        ErrorCode.CLIENT_DIALOG_TAKEN,
        HttpStatus.CONFLICT,
        {
          by: await this.names.of(leader),
        },
      );
    return changed !== null;
  }

  private assertReachable(chat: ClientBotChatWithBot): void {
    if (chat.mutedAt)
      throw new AppException(
        ErrorCode.CLIENT_DIALOG_MUTED,
        HttpStatus.CONFLICT,
      );
    if (unreachableBy(chat))
      throw new AppException(
        ErrorCode.CLIENT_DIALOG_UNREACHABLE,
        HttpStatus.CONFLICT,
      );
  }
}

function answerKey(userId: string, externalId: string): string {
  return `staff-answer:${userId}:${externalId}`;
}

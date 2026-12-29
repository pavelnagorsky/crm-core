import { Injectable, NotFoundException } from '@nestjs/common';
import {
  ClientBotConversation,
  ClientBotConversationStatus,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { assertPermission } from '../../access/utils/assert-permission.js';
import { Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { ClientQuestionCard } from '../../telegram/interfaces/client-question-card.interface.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { TelegramLinksService } from '../../telegram/services/telegram-links.service.js';
import { ClientReplyStatus } from '../enums/client-reply-status.enum.js';
import { ClientQuestion } from '../interfaces/client-question.interface.js';
import { ClientPeople } from './client-people.service.js';
import { ConversationStore } from './conversation-store.service.js';
import { QuestionCards } from './question-cards.service.js';
import { ReplyPrompts } from './reply-prompts.service.js';
import { StaffConversations } from './staff-conversations.service.js';

const NOT_SENT = 'Ваш ответ не отправлен.';

/**
 * Questions of clients answered from the bot of the team. A press that is late changes nothing: the person gets the card
 * as it is now.
 */
@Injectable()
export class TelegramQuestions {
  constructor(
    private readonly store: ConversationStore,
    private readonly staff: StaffConversations,
    private readonly people: ClientPeople,
    private readonly questions: QuestionCards,
    private readonly prompts: ReplyPrompts,
    private readonly chats: ClientBotChats,
    private readonly links: TelegramLinksService,
    private readonly cards: TelegramCardsService,
  ) {}

  async card(user: TokenPayloadDto, id: string): Promise<ClientQuestionCard> {
    return this.cardOf(user, (await this.load(user, id)).conversation);
  }

  /** Null: a reply to this message goes to the client. A card: answering is not possible now. */
  async prompt(
    user: TokenPayloadDto,
    id: string,
    messageId: number,
  ): Promise<ClientQuestionCard | null> {
    const { conversation } = await this.load(user, id);
    const card = await this.cardOf(user, conversation);
    const link = await this.links.findByUser(user.sub);
    if (!link || !canAnswer(card)) return card;
    await this.prompts.remember(link.id, messageId, id);
    return null;
  }

  async take(user: TokenPayloadDto, id: string): Promise<ClientQuestionCard> {
    const { conversation, chat } = await this.load(user, id);
    if (!chat.mutedAt) await this.staff.take(conversation, user.sub);
    return this.card(user, id);
  }

  async release(
    user: TokenPayloadDto,
    id: string,
  ): Promise<ClientQuestionCard> {
    const { conversation } = await this.load(user, id);
    await this.unlessTaken(() => this.staff.release(conversation, user.sub));
    return this.card(user, id);
  }

  async close(user: TokenPayloadDto, id: string): Promise<ClientQuestionCard> {
    const { conversation } = await this.load(user, id);
    await this.unlessTaken(() => this.staff.close(conversation, user.sub));
    return this.card(user, id);
  }

  async mute(
    user: TokenPayloadDto,
    id: string,
    isMuted: boolean,
  ): Promise<ClientQuestionCard> {
    const { conversation, chat } = await this.load(user, id);
    await this.people.mute(
      chat,
      isMuted,
      auditActorFromToken(user, conversation.locationId!),
    );
    return this.card(user, id);
  }

  /**
   * A text written as a reply to a message of the bot; `externalId`: of the text, a repeat is sent once. What became of
   * the question comes as a card of its own: it follows the changes and leaves the chat with the access.
   */
  async reply(
    user: TokenPayloadDto,
    messageId: number,
    text: string,
    externalId: string,
  ): Promise<ClientReplyStatus> {
    const link = await this.links.findByUser(user.sub);
    if (!link) return ClientReplyStatus.UNCLEAR;
    const target = await this.targetOf(link.id, messageId);
    if (typeof target === 'string') return target;
    const question = await this.load(user, target.id);
    const { conversation, chat } = question;
    const isSent = await this.staff.isTaken(user.sub, externalId);
    const refusal = isSent
      ? null
      : await this.answer(user, question, text, externalId);
    // Closed a moment before the answer: the answer has opened a new one.
    const open = (await this.store.findOpen(chat.id)) ?? conversation;
    if (!refusal) await this.prompts.remember(link.id, messageId, open.id);
    await this.cards.sendOne({
      linkId: link.id,
      kind: TelegramCardKind.CLIENT_QUESTION,
      dedupeKey: `reply:${externalId}`,
      brandId: chat.bot.brandId,
      locationId: conversation.locationId,
      bookingId: null,
      sourceId: refusal ? conversation.id : open.id,
      payload: { afterReply: true, note: refusal && NOT_SENT },
      silent: true,
      sendAt: new Date(),
      expiresAt: null,
    });
    return refusal ?? ClientReplyStatus.SENT;
  }

  /** Null: the answer has gone to the client. */
  private async answer(
    user: TokenPayloadDto,
    { conversation, chat }: ClientQuestion,
    text: string,
    externalId: string,
  ): Promise<ClientReplyStatus | null> {
    if (
      conversation.status === ClientBotConversationStatus.CLOSED ||
      chat.mutedAt
    )
      return ClientReplyStatus.CLOSED;
    try {
      await this.staff.reply(chat, {
        userId: user.sub,
        lines: text.split('\n').map((line) => [{ text: line }]),
        takeOver: false,
        locationId: conversation.locationId,
        externalId,
      });
      return null;
    } catch (error) {
      if (hasCode(error, ErrorCode.CLIENT_DIALOG_TAKEN))
        return ClientReplyStatus.TAKEN;
      if (
        hasCode(error, ErrorCode.CLIENT_DIALOG_MUTED) ||
        hasCode(error, ErrorCode.CLIENT_DIALOG_UNREACHABLE)
      )
        return ClientReplyStatus.CLOSED;
      throw error;
    }
  }

  private async targetOf(
    linkId: string,
    messageId: number,
  ): Promise<{ id: string } | ClientReplyStatus> {
    const prompted = await this.prompts.conversationOf(linkId, messageId);
    if (prompted) return { id: prompted };
    const card = await this.cards.findByMessage(linkId, messageId);
    if (card?.kind === TelegramCardKind.ASSISTANT)
      return ClientReplyStatus.NOT_A_QUESTION;
    return card?.kind === TelegramCardKind.CLIENT_QUESTION && card.sourceId
      ? { id: card.sourceId }
      : ClientReplyStatus.UNCLEAR;
  }

  private async load(
    user: TokenPayloadDto,
    id: string,
  ): Promise<ClientQuestion> {
    const conversation = await this.store.find(id);
    if (!conversation?.locationId) throw new NotFoundException();
    assertPermission(user, Write(Claim.BOOKING), conversation.locationId);
    const chat = await this.chats.findById(conversation.chatId);
    if (!chat) throw new NotFoundException();
    return { conversation, chat };
  }

  private async cardOf(
    { sub }: TokenPayloadDto,
    conversation: ClientBotConversation,
  ): Promise<ClientQuestionCard> {
    const card = await this.questions.of(conversation, sub);
    if (!card) throw new NotFoundException();
    return card;
  }

  /** Somebody else leads the talk by now: the card says who. */
  private async unlessTaken(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (!hasCode(error, ErrorCode.CLIENT_DIALOG_TAKEN)) throw error;
    }
  }
}

function canAnswer({ actions }: ClientQuestionCard): boolean {
  return actions.includes('reply') || actions.includes('writeMore');
}

function hasCode(error: unknown, { code }: ErrorCodeEntry): boolean {
  return error instanceof AppException && error.errorCode === code;
}

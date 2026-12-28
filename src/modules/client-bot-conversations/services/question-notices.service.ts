import { Injectable } from '@nestjs/common';
import { ClientBotConversation, Prisma } from '@prisma/client';
import { textStart } from '../../../shared/utils/text-start.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotWords } from '../../client-bot/services/client-bot-words.service.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { ClientQuestionAsked } from '../events/client-conversation.events.js';
import { personName } from '../rules/person-name.js';
import { ReplyPrompts } from './reply-prompts.service.js';

type Tx = Prisma.TransactionClient;

/** Of a notification in the bell. */
const TEXT_LENGTH = 200;

/** Who of the salon hears that a client waits. */
@Injectable()
export class QuestionNotices {
  constructor(
    private readonly publisher: DomainEventPublisher,
    private readonly cards: TelegramCardsService,
    private readonly prompts: ReplyPrompts,
    private readonly words: ClientBotWords,
  ) {}

  /** Everyone who leads the bookings of the location: `staff-notifications` finds them. */
  async tellTeam(
    conversation: ClientBotConversation,
    chat: ClientBotChatWithBot,
    isReminder: boolean,
    tx: Tx,
  ): Promise<void> {
    await this.publish(conversation, chat, { isReminder, leaderId: null }, tx);
  }

  /**
   * The person who leads the talk. From Telegram: a changed card makes no sound, so a new one goes. From the cabinet: an
   * ordinary notification.
   */
  async tellLeader(
    conversation: ClientBotConversation,
    chat: ClientBotChatWithBot,
    now: Date,
    tx: Tx,
  ): Promise<void> {
    const { id, version, staffUserId, locationId } = conversation;
    const linkId =
      staffUserId && (await this.prompts.linkOf(id, staffUserId, tx));
    if (!linkId) {
      await this.publish(
        conversation,
        chat,
        { isReminder: false, leaderId: staffUserId },
        tx,
      );
      return;
    }
    await this.cards.create(
      [
        {
          linkId,
          kind: TelegramCardKind.CLIENT_QUESTION,
          dedupeKey: `${linkId}:question:${id}:${version}`,
          brandId: chat.bot.brandId,
          locationId,
          bookingId: null,
          sourceId: id,
          payload: {},
          silent: false,
          sendAt: now,
          expiresAt: null,
        },
      ],
      tx,
    );
  }

  private async publish(
    { id: conversationId, locationId }: ClientBotConversation,
    { id: chatId, name, bot }: ClientBotChatWithBot,
    whom: { isReminder: boolean; leaderId: string | null },
    tx: Tx,
  ): Promise<void> {
    const text = await this.words.lastText(chatId, tx);
    await this.publisher.publish(tx, ClientQuestionAsked, {
      brandId: bot.brandId,
      locationId,
      actor: whom.isReminder
        ? SYSTEM_ACTOR
        : { name: personName(name), role: AuditActorRole.CLIENT },
      data: {
        conversationId,
        chatId,
        clientName: name,
        text: text ? textStart(text, TEXT_LENGTH) : null,
        ...whom,
      },
    });
  }
}

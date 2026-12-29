import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ClientBotAuthor,
  ClientBotMessageStatus,
  ClientBotStatus,
  Prisma,
} from '@prisma/client';
import { subMilliseconds } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { AccessService } from '../../access/services/access.service.js';
import { TelegramLinksService } from '../../telegram/services/telegram-links.service.js';
import {
  MESSAGE_TEXT_LENGTH,
  OLD_BUTTON,
} from '../constants/client-bot.constants.js';
import { ANSWER_MS } from '../constants/client-bot-queue.constants.js';
import { CLIENT_BOT_MENU } from '../constants/client-bot-menu.constants.js';
import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import { ClientBotPressOrigin } from '../enums/client-bot-press-origin.enum.js';
import { ClientBotChatWithBot } from '../interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotHandlerKey } from '../interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../interfaces/client-bot-turn.interface.js';
import {
  ClientBotEvent,
  ClientBotUpdate,
} from '../interfaces/client-bot-update.interface.js';
import { answersClients } from '../rules/client-bot-state.js';
import { ClientBotChats } from './client-bot-chats.service.js';
import { ClientBotMessages } from './client-bot-messages.service.js';
import { ClientBotRegistry } from './client-bot-registry.service.js';

type Step = Exclude<
  ClientBotEvent,
  { type: ClientBotEventType.BLOCKED | ClientBotEventType.UNBLOCKED }
>;

const ADMIN_KEYS: ClientBotHandlerKey[] = [
  'press:admin',
  'press:showAdmin',
  'press:askMove',
  'press:askCancel',
  'choice:adminPlace',
];

/** The one entrance of everything people do in the bots: who it is, whether the bot answers them, and who answers. */
@Injectable()
export class ClientBotUpdates {
  constructor(
    private readonly db: DatabaseService,
    private readonly chats: ClientBotChats,
    private readonly messages: ClientBotMessages,
    private readonly registry: ClientBotRegistry,
    private readonly people: TelegramLinksService,
    private readonly access: AccessService,
  ) {}

  /** A note for the pressed button, or null. A failure is thrown: Telegram brings the update again. */
  async take(
    { botId, person, event }: ClientBotUpdate,
    now = new Date(),
  ): Promise<string | null> {
    const bot = await this.db.clientBot.findUnique({
      where: { id: botId },
      select: { id: true },
    });
    if (!bot) throw new NotFoundException();
    if (
      event.type === ClientBotEventType.BLOCKED ||
      event.type === ClientBotEventType.UNBLOCKED
    ) {
      const isBlocked = event.type === ClientBotEventType.BLOCKED;
      await this.chats.setBlocked(
        botId,
        person.telegramUserId,
        isBlocked ? now : null,
      );
      return null;
    }

    const chat = await this.chats.open(botId, person, now);
    const isButton =
      event.type === ClientBotEventType.PRESS &&
      event.from === ClientBotPressOrigin.BUTTON;
    const receivedId = isButton
      ? null
      : await this.receive(chat.id, event, now);
    // Telegram brought again what is answered.
    if (!isButton && !receivedId) return null;
    try {
      const note = await this.answer(chat, event, receivedId, now);
      if (receivedId)
        await this.db.clientBotMessage.updateMany({
          where: { id: receivedId },
          data: { claimedAt: null },
        });
      return note;
    } catch (error) {
      // The next try must not look like a repeat.
      if (receivedId)
        await this.db.clientBotMessage.deleteMany({
          where: { id: receivedId },
        });
      throw error;
    }
  }

  private async answer(
    chat: ClientBotChatWithBot,
    event: Step,
    receivedId: string | null,
    now: Date,
  ): Promise<string | null> {
    const { bot } = chat;
    const isTest =
      bot.status === ClientBotStatus.TESTING &&
      !bot.stoppedAt &&
      (await this.isTeam(chat));
    const pressed = await this.pressed(chat.id, event);
    if (!pressed) return OLD_BUTTON;
    const key = keyOf(event, pressed.choice);
    await this.forgetPrompts(chat, event, key);
    const handler = this.registry.handlerOf(key);
    const isClosed =
      bot.status === ClientBotStatus.PAUSED ||
      (bot.status === ClientBotStatus.ACTIVE && !!bot.stoppedAt);
    if (
      !answersClients(bot) &&
      !isTest &&
      !(isClosed && handler?.worksWhenClosed)
    ) {
      await this.messages.send({
        chatId: chat.id,
        kind:
          bot.status === ClientBotStatus.REPLACED
            ? ClientBotMessageKind.MOVED
            : ClientBotMessageKind.NOT_WORKING,
      });
      return null;
    }
    return handler
      ? handler.handle({ chat, event, receivedId, ...pressed, isTest, now })
      : null;
  }

  /** Another button after «Администратор» or a request for a name: the next text is for the bot again. */
  private async forgetPrompts(
    chat: ClientBotChatWithBot,
    { type }: Step,
    key: ClientBotHandlerKey,
  ): Promise<void> {
    if (type !== ClientBotEventType.START && type !== ClientBotEventType.PRESS)
      return;
    // Buttons about a question to a person of the salon do not end it.
    if (chat.asksAdminAt && !ADMIN_KEYS.includes(key)) {
      await this.chats.forgetQuestion(chat.id);
      chat.asksAdminAt = null;
    }
    if (chat.namesDraftId) {
      await this.chats.forgetName(chat.id);
      chat.namesDraftId = null;
    }
  }

  /** Null: a button of another chat or of a message that has changed since. */
  private async pressed(
    chatId: string,
    event: Step,
  ): Promise<Pick<ClientBotTurn, 'pressedId' | 'choice'> | null> {
    if (event.type !== ClientBotEventType.PRESS)
      return { pressedId: null, choice: null };
    const { press, from, messageId } = event;
    if (press.do === 'choice') {
      const choice = await this.messages.choiceOf(chatId, press);
      return choice && { pressedId: press.id, choice };
    }
    const message =
      from === ClientBotPressOrigin.BUTTON
        ? await this.messages.findByTelegram(chatId, messageId)
        : null;
    return { pressedId: message?.id ?? null, choice: null };
  }

  /** Null: this message is answered. One left unanswered by a crash is taken again, one in work comes back later. */
  private async receive(
    chatId: string,
    event: Step,
    now: Date,
  ): Promise<string | null> {
    const [created] = await this.db.clientBotMessage.createManyAndReturn({
      data: [
        {
          chatId,
          author: ClientBotAuthor.CLIENT,
          status: ClientBotMessageStatus.RECEIVED,
          telegramMessageId: event.messageId,
          claimedAt: now,
          ...contentOf(event),
        },
      ],
      skipDuplicates: true,
      select: { id: true },
    });
    if (created) return created.id;
    const known = {
      chatId,
      author: ClientBotAuthor.CLIENT,
      telegramMessageId: event.messageId,
    };
    const [left] = await this.db.clientBotMessage.updateManyAndReturn({
      where: { ...known, claimedAt: { lt: subMilliseconds(now, ANSWER_MS) } },
      data: { claimedAt: now },
      select: { id: true },
    });
    if (left) return left.id;
    const inWork = await this.db.clientBotMessage.count({
      where: { ...known, claimedAt: { not: null } },
    });
    if (inWork) throw new ServiceUnavailableException();
    return null;
  }

  /** Before the bot is opened to clients only the people of the business try it. */
  private async isTeam(chat: ClientBotChatWithBot): Promise<boolean> {
    const link = await this.people.findByTelegram(chat.telegramUserId);
    const access = link && (await this.access.userAccess(link.userId));
    return (
      !!access &&
      [...access.brandMemberships, ...access.locationMemberships].some(
        ({ brandId }) => brandId === chat.bot.brandId,
      )
    );
  }
}

function keyOf(
  event: Step,
  choice: Prisma.JsonObject | null,
): ClientBotHandlerKey {
  if (event.type !== ClientBotEventType.PRESS) return event.type;
  const { press } = event;
  return press.do === 'choice'
    ? `choice:${String(choice?.do)}`
    : `press:${press.do}`;
}

/** What the conversation in the cabinet shows; a shared phone is not repeated there. */
function contentOf(
  event: Step,
): Pick<Prisma.ClientBotMessageCreateManyInput, 'kind' | 'text' | 'photoKey'> {
  const kind = event.type.toUpperCase();
  switch (event.type) {
    case ClientBotEventType.TEXT:
      return { kind, text: cut(event.text) };
    case ClientBotEventType.PHOTO:
      return {
        kind,
        text: event.caption && cut(event.caption),
        photoKey: event.photoId,
      };
    case ClientBotEventType.PRESS:
      return { kind, text: CLIENT_BOT_MENU[event.press.do] };
    default:
      return { kind };
  }
}

function cut(text: string): string {
  return Array.from(text).slice(0, MESSAGE_TEXT_LENGTH).join('');
}

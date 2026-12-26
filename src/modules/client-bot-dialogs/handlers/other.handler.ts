import { Injectable } from '@nestjs/common';
import { ClientBotConversationStatus } from '@prisma/client';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';
import { onlyTextScreen } from '../rules/dialog-screens.js';

/** Voice, a sticker, a file. */
@Injectable()
export class OtherHandler implements ClientBotHandler {
  readonly keys = [ClientBotEventType.OTHER] as const;

  constructor(
    private readonly conversations: ClientConversations,
    private readonly phones: ClientBotPhones,
    private readonly messages: ClientBotMessages,
    private readonly registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle({ chat, isTest, now }: ClientBotTurn): Promise<null> {
    if (chat.mutedAt) return null;
    const talk = isTest ? null : await this.conversations.addWords(chat, now);
    if (talk?.status === ClientBotConversationStatus.HUMAN) return null;
    const guest = await this.phones.guestOf(chat.id, undefined, now);
    const hasDialogs = await this.registry.acceptsDialogs(chat.bot.brandId, {
      isGuest: !guest,
      isTest,
    });
    await this.messages.answer(chat.id, { screen: onlyTextScreen(hasDialogs) });
    return null;
  }
}

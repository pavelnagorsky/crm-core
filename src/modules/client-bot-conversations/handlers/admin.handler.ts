import { Injectable } from '@nestjs/common';
import {
  OLD_BUTTON,
  WORDS_BEFORE_MS,
} from '../../client-bot/constants/client-bot.constants.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotHistory } from '../../client-bot/services/client-bot-history.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { inPlace, newMessage } from '../../client-bot-booking/rules/step-of.js';
import { AdminPlaceChoice } from '../interfaces/admin-place-choice.interface.js';
import { ClientConversations } from '../services/client-conversations.service.js';

/** «Администратор», «Показать администратору» and the location a question is for. */
@Injectable()
export class AdminHandler implements ClientBotHandler {
  readonly keys = [
    'press:admin',
    'press:showAdmin',
    'choice:adminPlace',
  ] as const;

  constructor(
    private readonly history: ClientBotHistory,
    private readonly chats: ClientBotChats,
    private readonly conversations: ClientConversations,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<string | null> {
    const { chat, event, now } = turn;
    if (event.type !== ClientBotEventType.PRESS) return null;
    switch (event.press.do) {
      case 'admin':
        await this.conversations.prompt(newMessage(turn));
        return null;
      case 'showAdmin': {
        const saidAt = await this.history.saidAt(chat.id, event.press.id);
        if (!saidAt) return OLD_BUTTON;
        // Older words are no part of a question: the person says it again.
        if (now.getTime() - saidAt.getTime() > WORDS_BEFORE_MS)
          await this.conversations.prompt(newMessage(turn));
        else await this.conversations.ask(inPlace(turn));
        return null;
      }
      case 'choice': {
        const { locationId } = turn.choice as unknown as AdminPlaceChoice;
        await this.chats.chooseLocation(chat.id, locationId);
        await this.conversations.ask({
          ...inPlace(turn),
          chat: { ...chat, locationId },
        });
        return null;
      }
      default:
        return null;
    }
  }
}

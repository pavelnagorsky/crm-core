import { Injectable } from '@nestjs/common';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { DialogWords } from '../services/dialog-words.service.js';

@Injectable()
export class TextHandler implements ClientBotHandler {
  readonly keys = [ClientBotEventType.TEXT] as const;

  constructor(
    private readonly words: DialogWords,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<null> {
    const { event, receivedId } = turn;
    if (event.type === ClientBotEventType.TEXT && receivedId)
      await this.words.take(turn, event.text, receivedId);
    return null;
  }
}

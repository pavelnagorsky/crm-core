import { Injectable } from '@nestjs/common';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { readChoice } from '../rules/choice.js';
import { inPlace, newMessage } from '../rules/step-of.js';
import { PlaceGuide } from '../services/place-guide.service.js';

/** «Записаться», «Контакты» and the choice of a location. */
@Injectable()
export class PlacesHandler implements ClientBotHandler {
  readonly keys = [
    'press:book',
    'press:contacts',
    'press:locations',
    'choice:place',
  ] as const;

  constructor(
    private readonly guide: PlaceGuide,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<null> {
    if (turn.event.type !== ClientBotEventType.PRESS) return null;
    switch (turn.event.press.do) {
      case 'book':
        await this.guide.invite(newMessage(turn));
        break;
      case 'contacts':
        await this.guide.contacts(newMessage(turn));
        break;
      case 'locations':
        await this.guide.askPlace(inPlace(turn));
        break;
      case 'choice': {
        const { locationId, next } = readChoice<'place'>(turn.choice);
        await this.guide.choose(inPlace(turn), locationId, next);
        break;
      }
    }
    return null;
  }
}

import { Injectable } from '@nestjs/common';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { forgetQuestion, forgottenScreen } from '../rules/place-screens.js';
import { inPlace } from '../rules/step-of.js';
import { BotDrafts } from '../services/bot-drafts.service.js';
import { PlaceGuide } from '../services/place-guide.service.js';

/** «Забыть мой номер». */
@Injectable()
export class ForgetHandler implements ClientBotHandler {
  readonly keys = [
    'press:forget',
    'press:forgetYes',
    'press:forgetNo',
  ] as const;
  readonly worksWhenClosed = true;

  constructor(
    private readonly phones: ClientBotPhones,
    private readonly drafts: BotDrafts,
    private readonly messages: ClientBotMessages,
    private readonly guide: PlaceGuide,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<string | null> {
    const { chat, event, pressedId: instead, now } = turn;
    if (event.type !== ClientBotEventType.PRESS) return null;
    if (event.press.do === 'forgetNo') {
      await this.guide.contacts(inPlace(turn));
      return null;
    }
    const guest = await this.phones.guestOf(chat.id, undefined, now);
    if (!guest) return 'Номер уже забыт';
    if (event.press.do === 'forgetYes') {
      await this.phones.forget(chat.id);
      // A card on the screen names the phone.
      await this.drafts.dropAll(chat.id);
    }
    await this.messages.answer(chat.id, {
      screen:
        event.press.do === 'forgetYes'
          ? forgottenScreen()
          : forgetQuestion(guest.phone),
      instead,
    });
    return null;
  }
}

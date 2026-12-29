import { Injectable } from '@nestjs/common';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { clientScreen } from '../../client-bot/rules/client-screen.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { placeText } from '../../client-bot-booking/rules/screen-text.js';
import { BotPlaces } from '../../client-bot-booking/services/bot-places.service.js';
import { DialogChoice } from '../interfaces/dialog-choice.type.js';
import { DialogIntake } from '../services/dialog-intake.service.js';
import { DialogWords } from '../services/dialog-words.service.js';

/** Buttons of the dialogue: a variant said for the person, and the location the question waits for. */
@Injectable()
export class DialogChoiceHandler implements ClientBotHandler {
  readonly keys = ['choice:say', 'choice:talkPlace'] as const;

  constructor(
    private readonly chats: ClientBotChats,
    private readonly messages: ClientBotMessages,
    private readonly places: BotPlaces,
    private readonly intake: DialogIntake,
    private readonly words: DialogWords,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<null> {
    const { chat, choice, pressedId, now } = turn;
    if (chat.mutedAt) return null;
    const pressed = choice as unknown as DialogChoice;
    if (pressed.do === 'say') {
      const { text } = pressed;
      if (!pressedId) return null;
      const id = await this.messages.noteSaid(chat.id, text, pressedId);
      if (id)
        try {
          await this.words.take(turn, text, id);
        } catch (error) {
          await this.messages.forgetSaid(id);
          throw error;
        }
      // The buttons go away, the question stays above with the answer.
      await this.messages.dropButtons(pressedId, `Вы выбрали: ${text}`);
      return null;
    }
    const { locationId } = pressed;
    await this.chats.chooseLocation(chat.id, locationId);
    const place = await this.places.find(locationId);
    await this.messages.answer(chat.id, {
      screen: clientScreen({ lines: [placeText(place)] }),
      instead: pressedId,
    });
    await this.intake.resume(chat.id, now);
    return null;
  }
}

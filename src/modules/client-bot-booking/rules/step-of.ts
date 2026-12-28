import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { DraftStep } from '../interfaces/draft-step.interface.js';

/** The answer comes as a new message. */
export function newMessage({ chat, isTest, now }: ClientBotTurn): DraftStep {
  return { chat, isTest, now };
}

/** The message with the pressed button turns into the answer. */
export function inPlace(turn: ClientBotTurn): DraftStep {
  return { ...newMessage(turn), instead: turn.pressedId };
}

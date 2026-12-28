import { BotGuest } from '../../client-bot-booking/interfaces/bot-guest.interface.js';
import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { DraftStep } from '../../client-bot-booking/interfaces/draft-step.interface.js';
import { Talk } from './talk.interface.js';

/** Words of a client that only the AI can answer. */
export interface DialogQuestion {
  step: DraftStep;
  answerAt: Date;
  guest: BotGuest;
  place: BotPlace;
  /** All the bot books in. */
  places: BotPlace[];
  talk: Talk;
}

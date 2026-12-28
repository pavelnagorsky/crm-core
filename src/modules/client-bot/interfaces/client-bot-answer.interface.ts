import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import { ClientBotChoice } from './client-bot-choice.interface.js';
import { ClientScreen } from './client-screen.interface.js';

/** A ready screen for a person, as the answer to their step. */
export interface ClientBotAnswer {
  screen: ClientScreen;
  /** `ANSWER` when it is not named. */
  kind?: ClientBotMessageKind.ANSWER | ClientBotMessageKind.PASSED_ON;
  /** Buttons above those of the screen; the press is `choice` with the number of the button. */
  choices?: ClientBotChoice[];
  bookingId?: string;
  dialogId?: string;
  /** The message with the pressed button: it turns into this screen. */
  instead?: string | null;
}

import { AssistantAction } from '@prisma/client';

import { TelegramAnswerExtras } from '../../telegram/interfaces/telegram-answer-extras.interface.js';

/** The message a choice was pressed under, to show in it what was chosen. */
export interface PressedChoice extends Omit<TelegramAnswerExtras, 'markdown'> {
  chosen: string;
  /** Null: the message offers an action. */
  answer: string | null;
  action: AssistantAction | null;
}

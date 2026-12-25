import { TelegramReplacedNotice } from './telegram-replaced-notice.interface.js';

export type TelegramCardJobData =
  | {
      cardId: string;
      /** Draw it again even if nothing changed: the bot shows a step of its own there now. */
      force?: boolean;
    }
  | { replaced: TelegramReplacedNotice };

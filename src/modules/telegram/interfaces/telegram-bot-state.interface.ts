import { TelegramAwaitedText } from '@prisma/client';

/** What the bot asks to remember; absent fields stay as they are. */
export interface TelegramBotState {
  locationId?: string;
  /** The screen the person has just opened: it replaces what the last one waited for. */
  screen?: {
    awaitedText: TelegramAwaitedText | null;
    askedText: string | null;
    /** YYYY-MM-DD: the day the screen shows. */
    day?: string | null;
  };
  menuVersion?: number;
}

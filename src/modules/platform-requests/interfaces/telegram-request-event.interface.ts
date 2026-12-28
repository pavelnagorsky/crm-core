import { PlatformRequestEventKind } from '@prisma/client';

/** What happened in a topic of the support group; the text stays in Telegram. */
export interface TelegramRequestEvent {
  eventKey: string;
  kind: PlatformRequestEventKind;
  at: string;
  topicId: string;
  case: number;
  topicUrl: string;
  telegramUserId: string;
  /** Null: the bot does not remember it. */
  name: string | null;
}

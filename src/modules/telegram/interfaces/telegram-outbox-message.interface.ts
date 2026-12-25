import { TelegramScreen } from './telegram-screen.type.js';

/** Body of POST /outbox. */
export interface TelegramOutboxMessage {
  chatId: number;
  /** The message to edit; null: a new one. */
  messageId: number | null;
  silent: boolean;
  screen: TelegramScreen;
}

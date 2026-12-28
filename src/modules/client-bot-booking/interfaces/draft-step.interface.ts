import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';

/** Where an answer goes. */
export interface DraftStep {
  chat: ClientBotChatWithBot;
  /** The message with the pressed button: it turns into the answer. */
  instead?: string | null;
  dialogId?: string;
  isTest: boolean;
  now: Date;
}

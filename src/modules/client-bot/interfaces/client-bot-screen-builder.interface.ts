import { ClientBotMessage } from '@prisma/client';
import { ClientBotChatWithBot } from './client-bot-chat-with-bot.type.js';
import { ClientScreen } from './client-screen.interface.js';

/** Makes the words of a message right before it is sent, from the facts as they are then. */
export interface ClientBotScreenBuilder {
  /** Message kinds it builds; a kind has one builder. */
  readonly kinds: readonly string[];
  /**
   * News the salon owes to the client (a booking, a reminder): sent only by a bot that works, and a failure is told
   * to others (`ClientBotMessageFailed`), so the news goes another way.
   */
  readonly isNotice?: boolean;
  /** Not news, but a failure is told as well. */
  readonly tellsFailure?: boolean;
  /** Null: nothing to say any more. */
  build(
    message: ClientBotMessage,
    chat: ClientBotChatWithBot,
    now: Date,
  ): Promise<ClientScreen | null>;
  /** After every successful send, an edit of a message in the chat too. */
  delivered?(message: ClientBotMessage): Promise<void>;
}

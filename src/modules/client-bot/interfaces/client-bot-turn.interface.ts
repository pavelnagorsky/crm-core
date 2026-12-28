import { Prisma } from '@prisma/client';
import { ClientBotChatWithBot } from './client-bot-chat-with-bot.type.js';
import { ClientBotEvent } from './client-bot-update.interface.js';

/** One step of a person in a bot that may answer them. */
export interface ClientBotTurn {
  chat: ClientBotChatWithBot;
  event: ClientBotEvent;
  /** The row of the message of the person; null for a press of a button. */
  receivedId: string | null;
  /** Our message with the pressed button; null: it was not a button under a message. */
  pressedId: string | null;
  /** What a pressed `choice` stands for. */
  choice: Prisma.JsonObject | null;
  /** The salon tries its bot: nothing real is booked. */
  isTest: boolean;
  now: Date;
}

import { Client, ClientBotMessage } from '@prisma/client';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientDialogConversation } from './client-dialog-conversation.interface.js';

/** A chat of the bot in the list of a location. */
export interface ClientDialog {
  chat: ClientBotChatWithBot & {
    location: { id: string; name: string } | null;
  };
  /** Confirmed by Telegram. */
  phone: string | null;
  client: Pick<Client, 'id' | 'firstName' | 'lastName'> | null;
  /** Tied by staff, not by the phone. */
  isClientLinked: boolean;
  lastMessage: ClientBotMessage | null;
  conversation: ClientDialogConversation | null;
}

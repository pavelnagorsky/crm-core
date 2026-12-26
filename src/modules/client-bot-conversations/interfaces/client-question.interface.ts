import { ClientBotConversation } from '@prisma/client';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';

export interface ClientQuestion {
  conversation: ClientBotConversation;
  chat: ClientBotChatWithBot;
}

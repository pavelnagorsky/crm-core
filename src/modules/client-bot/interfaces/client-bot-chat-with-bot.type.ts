import { ClientBot, ClientBotChat } from '@prisma/client';

/** A person in a bot, with the bot: enough to know the salon. */
export type ClientBotChatWithBot = ClientBotChat & { bot: ClientBot };

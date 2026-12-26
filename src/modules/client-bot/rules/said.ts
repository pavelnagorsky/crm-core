import { ClientBotAuthor, Prisma } from '@prisma/client';

/** What has really been said: a message of the bot that waits for its hour, or has not gone, has not. */
export const SAID = {
  OR: [
    { author: { not: ClientBotAuthor.BOT } },
    { telegramMessageId: { not: null } },
  ],
} satisfies Prisma.ClientBotMessageWhereInput;

/** `SAID` for raw SQL: the two change together. */
export const SAID_SQL = Prisma.sql`("author" <> 'BOT' OR "telegramMessageId" IS NOT NULL)`;

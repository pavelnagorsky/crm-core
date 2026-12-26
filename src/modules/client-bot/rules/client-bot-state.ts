import { ClientBot, ClientBotStatus, Prisma } from '@prisma/client';

/** Opened to clients and not stopped by Klendo. */
export function answersClients({
  status,
  stoppedAt,
}: Pick<ClientBot, 'status' | 'stoppedAt'>): boolean {
  return status === ClientBotStatus.ACTIVE && !stoppedAt;
}

/** Opened to clients once and not replaced: its chats are those of the salon. */
export const OPENED_WHERE = {
  status: { in: [ClientBotStatus.ACTIVE, ClientBotStatus.PAUSED] },
} satisfies Prisma.ClientBotWhereInput;

/** The salon may send its news through it. */
export const SENDS_NEWS_WHERE = {
  status: ClientBotStatus.ACTIVE,
  stoppedAt: null,
  brokenAt: null,
} as const;

export function sendsNews(
  bot: Pick<ClientBot, 'status' | 'stoppedAt' | 'brokenAt'>,
): boolean {
  return answersClients(bot) && !bot.brokenAt;
}

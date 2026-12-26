import { ClientBotConversationStatus, Prisma } from '@prisma/client';
import { OPENED_WHERE } from '../../client-bot/rules/client-bot-state.js';

export const OPEN_CONVERSATION = {
  status: { not: ClientBotConversationStatus.CLOSED },
} satisfies Prisma.ClientBotConversationWhereInput;

/** What the list of a location shows of a chat. */
export const DIALOG_CHAT_INCLUDE = {
  bot: true,
  location: { select: { id: true, name: true } },
  phone: { select: { phone: true, clientId: true } },
  conversations: { where: OPEN_CONVERSATION },
} satisfies Prisma.ClientBotChatInclude;

/**
 * Chats a location sees: whose open question is for it, who has chosen it, and who has not chosen any. A question open
 * at another location hides the chat here.
 */
export function dialogsOf(
  brandId: string,
  locationId: string,
): Prisma.ClientBotChatWhereInput {
  return {
    bot: {
      brandId,
      ...OPENED_WHERE,
    },
    OR: [
      { conversations: { some: { ...OPEN_CONVERSATION, locationId } } },
      {
        OR: [{ locationId }, { locationId: null }],
        conversations: {
          none: { ...OPEN_CONVERSATION, locationId: { not: locationId } },
        },
      },
    ],
  };
}

/** Somebody of the location has to answer. */
export function waitingAt(
  locationId: string,
): Prisma.ClientBotConversationWhereInput {
  return {
    ...OPEN_CONVERSATION,
    locationId,
    waitingSince: { not: null },
  };
}

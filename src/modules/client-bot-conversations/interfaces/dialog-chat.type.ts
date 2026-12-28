import { Prisma } from '@prisma/client';
import { DIALOG_CHAT_INCLUDE } from '../rules/dialog-where.js';

/** A chat with what the list of a location shows of it. */
export type DialogChat = Prisma.ClientBotChatGetPayload<{
  include: typeof DIALOG_CHAT_INCLUDE;
}>;

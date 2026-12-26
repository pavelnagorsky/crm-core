import { ClientBotAuthor, Prisma } from '@prisma/client';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';

/** An answer of a person of the salon. */
export const ANSWERED_BY_PERSON = {
  author: ClientBotAuthor.STAFF,
} satisfies Prisma.ClientBotMessageWhereInput;

/** An answer of a person or of the AI; a question passed on (`PASSED_ON`) is not answered. */
export const ANSWERED = {
  OR: [
    ANSWERED_BY_PERSON,
    {
      author: ClientBotAuthor.BOT,
      kind: ClientBotMessageKind.ANSWER,
      dialogId: { not: null },
      text: { not: null },
    },
  ],
} satisfies Prisma.ClientBotMessageWhereInput;

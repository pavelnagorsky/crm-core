import { ClientBotConversation } from '@prisma/client';

/** One transition; `version` grows with it by itself. */
export type ConversationChange = Partial<
  Pick<
    ClientBotConversation,
    | 'status'
    | 'staffUserId'
    | 'waitingSince'
    | 'lastStaffAt'
    | 'remindedAt'
    | 'releasedAt'
    | 'closedAt'
  >
>;

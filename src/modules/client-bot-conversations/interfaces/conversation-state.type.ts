import { ClientBotConversation } from '@prisma/client';

/** What the rules of a conversation look at. */
export type ConversationState = Pick<
  ClientBotConversation,
  | 'status'
  | 'locationId'
  | 'staffUserId'
  | 'waitingSince'
  | 'lastStaffAt'
  | 'remindedAt'
  | 'releasedAt'
>;

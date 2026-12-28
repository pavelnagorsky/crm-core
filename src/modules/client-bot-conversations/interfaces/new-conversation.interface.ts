import { ClientBotConversation } from '@prisma/client';

export interface NewConversation extends Pick<
  ClientBotConversation,
  'chatId' | 'locationId'
> {
  status?: ClientBotConversation['status'];
  staffUserId?: string;
  waitingSince?: Date;
  lastStaffAt?: Date;
  /** The business, when the person has no confirmed phone: such questions are limited. */
  guestOf?: string;
  now: Date;
}

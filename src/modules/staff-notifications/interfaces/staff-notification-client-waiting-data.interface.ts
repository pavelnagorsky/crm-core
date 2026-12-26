import { StaffNotificationKind } from '@prisma/client';

/** A client of the bot waits for a person of the salon. */
export interface StaffNotificationClientWaitingData {
  kind: typeof StaffNotificationKind.CLIENT_WAITING;
  conversationId: string;
  /** As in Telegram, may be empty. */
  clientName: string;
  /** The start of the last text; null: a photo without words. */
  messageText: string | null;
  /** Nobody has answered for 15 working minutes. */
  isReminder: boolean;
}

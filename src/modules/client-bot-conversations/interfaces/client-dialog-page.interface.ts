import { ClientBotMessage } from '@prisma/client';

/** Messages of a chat from new to old. */
export interface ClientDialogPage {
  items: ClientBotMessage[];
  hasMore: boolean;
  /** Who of the salon wrote, by user id. */
  staffNames: Map<string, string>;
}

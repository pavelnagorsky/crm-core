import { ClientBotConversation } from '@prisma/client';

/** The open conversation of a chat. */
export interface ClientDialogConversation {
  row: ClientBotConversation;
  staffName: string | null;
  /** The bot is silent: a person leads the talk now. */
  isLed: boolean;
}

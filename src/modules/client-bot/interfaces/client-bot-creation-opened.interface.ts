import { ClientBotCreationStatus } from '../enums/client-bot-creation-status.enum.js';

/** What the owner sees in the team bot; the names are for the window of Telegram. */
export interface ClientBotCreationOpened {
  status: ClientBotCreationStatus;
  brandName: string | null;
  name: string | null;
  username: string | null;
}

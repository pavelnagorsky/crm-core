import { ClientBotRegisteredStatus } from '../enums/client-bot-registered-status.enum.js';

export interface ClientBotRegistered {
  status: ClientBotRegisteredStatus;
  brandName: string | null;
  /** The page of the bot in the cabinet. */
  url: string | null;
}

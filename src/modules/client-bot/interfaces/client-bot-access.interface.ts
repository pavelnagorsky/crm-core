/** What the process needs to act for a bot; the token travels with the work and is not kept there. */
export interface ClientBotAccess {
  id: string;
  telegramBotId: number;
  token: string;
}

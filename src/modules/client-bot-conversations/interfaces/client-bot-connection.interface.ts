/** The chat of a client in the bot of the business and where the reader opens it. */
export interface ClientBotConnection {
  chatId: string;
  locationId: string;
  connectedAt: Date;
}

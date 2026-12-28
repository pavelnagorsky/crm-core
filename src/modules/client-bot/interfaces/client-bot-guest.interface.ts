/** The client behind a chat: the phone Telegram confirmed and the card staff tied to it. */
export interface ClientBotGuest {
  phone: string;
  /** Null: the client with this phone, if there is one. */
  clientId: string | null;
}

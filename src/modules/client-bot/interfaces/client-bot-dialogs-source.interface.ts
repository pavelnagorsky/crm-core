/** What the bots know of the AI; the module of dialogues tells it. */
export interface ClientBotDialogsSource {
  /** The AI would take a new dialogue now. */
  accepts(
    brandId: string,
    by: { isGuest: boolean; isTest: boolean },
  ): Promise<boolean>;
  /** A dialogue of the chat goes on: what was begun in it may be finished. */
  isLive(chatId: string, now: Date): Promise<boolean>;
  /** The person of the chat has booked. */
  noteBooked(chatId: string): Promise<void>;
  /** A question that waited for a phone, a place or a person is answered now. False: none waits. */
  resume(chatId: string): Promise<boolean>;
}

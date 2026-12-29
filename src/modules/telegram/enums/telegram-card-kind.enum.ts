/** Values are stored in TelegramCard.kind: never rename one. */
export enum TelegramCardKind {
  /** A staff notification or a request shown by a press. */
  NOTICE = 'notice',
  /** Schedule of tomorrow. */
  TOMORROW = 'tomorrow',
  /** Totals of the day. */
  DAY_SUMMARY = 'day-summary',
  /** The end of a request to the AI. */
  ASSISTANT = 'assistant',
  /** A client of the salon's bot waits for a person: `sourceId` is the conversation. */
  CLIENT_QUESTION = 'client-question',
  /** A booking the person opened. */
  BOOKING = 'booking',
  /** A client the person opened: `sourceId` is the client. */
  CLIENT = 'client',
}

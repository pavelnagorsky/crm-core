/** Answers of the process to a message, docs/client-bot-api.md. */
export enum ClientBotSendStatus {
  SENT = 'sent',
  /** The person blocked the bot. */
  BLOCKED = 'blocked',
  /** The chat or the message to edit is not there. */
  GONE = 'gone',
  REJECTED = 'rejected',
  RETRY = 'retry',
  /** Telegram does not take the token. */
  UNAUTHORIZED = 'unauthorized',
}

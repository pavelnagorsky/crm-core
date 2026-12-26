export enum ClientBotCheckStatus {
  OK = 'ok',
  UNAUTHORIZED = 'unauthorized',
  /** Telegram did not answer: says nothing about the bot. */
  UNKNOWN = 'unknown',
}

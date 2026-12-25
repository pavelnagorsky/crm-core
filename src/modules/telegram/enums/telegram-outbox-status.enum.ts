/** Answers of the bot to POST /outbox. */
export enum TelegramOutboxStatus {
  SENT = 'sent',
  /** The person blocked the bot. */
  BLOCKED = 'blocked',
  /** The person deleted the message. */
  GONE = 'gone',
  /** Telegram asks to wait. */
  RETRY = 'retry',
  /** Telegram refuses such a message. */
  REJECTED = 'rejected',
}

export enum TelegramConnectStatus {
  CONNECTED = 'CONNECTED',
  /** The link is unknown, used or older than 10 minutes. */
  EXPIRED = 'EXPIRED',
  /** This Telegram belongs to another Klendo user. */
  TAKEN = 'TAKEN',
}

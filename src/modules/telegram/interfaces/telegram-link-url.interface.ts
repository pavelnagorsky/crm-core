export interface TelegramLinkUrl {
  /** t.me link that starts the bot with a one-time token. */
  url: string;
  expiresAt: Date;
}

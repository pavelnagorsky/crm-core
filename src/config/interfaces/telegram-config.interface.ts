/** The Telegram bot of the team; all four or none. */
export interface ITelegramConfig {
  /** The bot sends it with every request. */
  botKey?: string;
  /** Sent to the bot with every card. */
  outboxKey?: string;
  outboxUrl?: string;
  /** For the t.me link, without «@». */
  botUsername?: string;
}

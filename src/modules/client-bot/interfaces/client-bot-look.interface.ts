/** How a bot looks in Telegram. */
export interface ClientBotLook {
  name: string;
  /** Before the first message. */
  description: string;
  /** In the profile. */
  about: string;
  /** Of the bot itself or of the brand; null: the first letter of the name. */
  logoUrl: string | null;
}

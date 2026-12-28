/** Bots of salons for their clients (docs/client-bot-api.md); all five or none. */
export interface IClientBotConfig {
  /** The process client-bot sends it with every request. */
  key?: string;
  /** Sent to the process with every request. */
  outboxKey?: string;
  outboxUrl?: string;
  /** Encrypts tokens of the bots at rest. */
  tokensKey?: string;
  /** The team bot: only it can ask Telegram for tokens of the bots it manages. */
  managedUrl?: string;
}

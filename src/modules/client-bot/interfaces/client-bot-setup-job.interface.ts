export interface ClientBotSetupJob {
  botId: string;
  /** Teardown takes the webhook of a replaced bot away. */
  task: 'setup' | 'teardown';
}

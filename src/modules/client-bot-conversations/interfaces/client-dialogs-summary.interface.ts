export interface ClientDialogsSummary {
  /** Of the bot open to clients; null: the business has none. */
  botUsername: string | null;
  waitingCount: number;
}

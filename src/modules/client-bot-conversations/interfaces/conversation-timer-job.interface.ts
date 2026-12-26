export interface ConversationTimerJob {
  conversationId: string;
  /** A conversation that has changed since has a job of its own. */
  version: number;
}

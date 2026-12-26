/** What the time does to a conversation. */
export enum ConversationTimer {
  /** 15 minutes: the team is told again. */
  REMIND = 'REMIND',
  /** An hour: the client gets the phone of the salon, the bot answers again. */
  GIVE_PHONE = 'GIVE_PHONE',
  /** The salon has closed: the bot answers again, the question waits. */
  END_LEAD = 'END_LEAD',
  /** The client had nothing more to say for 2 hours. */
  CLOSE = 'CLOSE',
}

/** What became of a reply to a message of the team bot. */
export enum ClientReplyStatus {
  SENT = 'SENT',
  /** Another person answers the client. */
  TAKEN = 'TAKEN',
  /** Nobody can answer it any more. */
  CLOSED = 'CLOSED',
  /** The text is for the assistant. */
  NOT_A_QUESTION = 'NOT_A_QUESTION',
  UNCLEAR = 'UNCLEAR',
}

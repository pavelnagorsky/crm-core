/** A participant goes to another session of the same service. */
export interface ParticipantMove {
  groupSessionId: string;
  /** From the cabinet, confirmed by the person: over the seats of the session. */
  allowOverbook: boolean;
  /** The guest moves the booking by the link: the price they saw. Null - staff move it. */
  expectedTotal: string | null;
  /** The guest moves it in the bot of the salon. */
  viaBot?: boolean;
}

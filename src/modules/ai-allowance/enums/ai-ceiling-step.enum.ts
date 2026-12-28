/** What a reached part of the ceiling of a day means. */
export enum AiCeilingStep {
  /** The brands that have not paid stop, the rest go on. */
  TRIALS_PAUSED = 'TRIALS_PAUSED',
  /** The whole ceiling: paid brands go on up to the double. */
  LIMIT_REACHED = 'LIMIT_REACHED',
  /** Paused for everybody until midnight. */
  PAUSED = 'PAUSED',
}

/** Why a client's level changed (`loyalty.level-changed`, docs/loyalty-stage2-api.md, section 16). */
export enum LevelChangeReason {
  /** A purchase raised the sum of 12 months. */
  PURCHASE = 'PURCHASE',
  /** A purchase stopped counting and the level it gave was taken back. */
  ROLLBACK = 'ROLLBACK',
  /** The review day came. */
  REVIEW = 'REVIEW',
  /** The program was saved or switched on. */
  PROGRAM = 'PROGRAM',
}

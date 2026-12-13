/** Why the levels of a program cannot be saved: `responseValue.reason` of 400 LOYALTY_LEVELS_INVALID. */
export enum LoyaltyLevelsInvalidReason {
  /** The first level does not start at 0. */
  FIRST_NOT_ZERO = 'FIRST_NOT_ZERO',
  /** Thresholds do not strictly grow. */
  NOT_ASCENDING = 'NOT_ASCENDING',
  /** Two levels have the same name, case ignored. */
  DUPLICATE_NAME = 'DUPLICATE_NAME',
  /** A level id is not a level of this program. */
  UNKNOWN_ID = 'UNKNOWN_ID',
}

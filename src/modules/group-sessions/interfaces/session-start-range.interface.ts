/** Bounds of the start of the sessions of a series; an absent bound is open. */
export interface SessionStartRange {
  gte?: Date;
  gt?: Date;
  lt?: Date;
}

/** Where the stages of a visit start, in minutes from its start, and how long the visit lasts. */
export interface StageLayout {
  /** Offset of stage `s` from the visit start: the longest lines of the stages before it. */
  offsets: number[];
  /** Length of the visit: the sum of the longest line of every stage. */
  envelope: number;
}

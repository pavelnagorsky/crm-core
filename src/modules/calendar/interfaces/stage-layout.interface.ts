/** Where the stages of a visit start, in minutes from its start, and how long the visit lasts. */
export interface StageLayout {
  /** Offset of stage `s` from the visit start: the longest lines (buffer included) of the stages before it. */
  offsets: number[];
  /** Length of the visit: the sum of the longest line of every stage, buffers included. */
  envelope: number;
  /** When the last service ends, buffers after it not counted: what has to fit in a shift. */
  serviceEnvelope: number;
}

/** Where a booking moves: a start or another class. */
export interface MoveTarget {
  /** Local time of the location. */
  startAt: string;
  sessionId: string | null;
  /** The price there, a decimal string: the person agrees to it. */
  total: string;
}

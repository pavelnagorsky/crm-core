/** What a step of a history import did. */
export enum HistoryStepStatus {
  DONE = 'DONE',
  /** Done by an earlier run. */
  EXISTS = 'EXISTS',
  /** A person has changed the visit since: it is left as it is. */
  CHANGED = 'CHANGED',
  DELETED = 'DELETED',
  /** No visit was booked with this key. */
  NOT_FOUND = 'NOT_FOUND',
  REFUSED = 'REFUSED',
}

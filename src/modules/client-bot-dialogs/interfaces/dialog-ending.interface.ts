/** How an answer ends. `act` runs only when nothing has stopped the request; the request is closed after it. */
export interface DialogEnding {
  act: () => Promise<unknown>;
  /** The request was not about the salon. */
  isOffTopic?: boolean;
  /** The question goes to a person of the salon. */
  isPassedOn?: boolean;
}

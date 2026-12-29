/** What the AI waits for from the person. */
export enum AssistantWaitingKind {
  /** A press under an offered action. */
  PRESS = 'PRESS',
  /** Words: it asked something. */
  WORDS = 'WORDS',
  /** Nothing yet: it is still answering, words join the question. */
  ANSWERING = 'ANSWERING',
}

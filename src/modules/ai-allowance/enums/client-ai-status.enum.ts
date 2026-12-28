/** Where a business is with the AI for clients. Used up dialogues are seen from the numbers. */
export enum ClientAiStatus {
  /** The plan is not paid or support stopped the business. */
  CLOSED = 'CLOSED',
  /** Switched off by Klendo. */
  DISABLED = 'DISABLED',
  /** Nothing was tried or paid. */
  NEW = 'NEW',
  TRIAL = 'TRIAL',
  PAID = 'PAID',
  /** The paid month is over, its rest works for a few days more. */
  GRACE = 'GRACE',
  /** The trial or the paid term is over. */
  ENDED = 'ENDED',
}

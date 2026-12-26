/** Why the AI does not answer a client. The client never learns it, the dialogue picks what to offer instead. */
export enum ClientAiRefusal {
  /** The plan of the business is not paid or support stopped it: no booking either. */
  BRAND_CLOSED = 'BRAND_CLOSED',
  /** No trial and nothing paid, or switched off by Klendo. */
  OFF = 'OFF',
  /** The dialogues of the period are used. */
  OVER = 'OVER',
  /** The ceiling of the day of Klendo, until midnight. */
  PAUSED = 'PAUSED',
  /** The part of people without a phone is used: «Поделитесь номером, и продолжим». */
  GUEST_LIMIT = 'GUEST_LIMIT',
}

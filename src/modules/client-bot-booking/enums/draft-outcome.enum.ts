/** What a person sees after a visit was prepared. */
export enum DraftOutcome {
  /** The card with «Записаться». */
  SHOWN = 'SHOWN',
  /** The phone is asked for; the card comes after it. */
  PHONE = 'PHONE',
  /** The time is taken: others are offered. */
  TAKEN = 'TAKEN',
  /** Said why it cannot be booked here. */
  REFUSED = 'REFUSED',
}

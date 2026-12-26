/** Why the AI does not answer, as far as the client is concerned. */
export enum DialogRefusal {
  /** Only buttons for now: not paid, used up, too many answers, off topic. */
  BUTTONS = 'BUTTONS',
  /** Too many people without a phone: a phone opens the way. */
  PHONE = 'PHONE',
  /** Online booking of the business is closed. */
  CLOSED = 'CLOSED',
}

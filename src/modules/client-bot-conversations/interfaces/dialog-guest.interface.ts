/** Who the person of a chat is to the salon. */
export interface DialogGuest {
  /** Confirmed by Telegram. */
  phone: string | null;
  /** The nearest visit. */
  bookedAt: Date | null;
}

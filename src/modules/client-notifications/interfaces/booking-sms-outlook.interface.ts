/** What messages the guest of a booking will get from now on, as the location is set up now: each goes one way. */
export interface BookingSmsOutlook {
  /** When the next reminder goes out by SMS; null when none will. */
  nextReminderAt: Date | null;
  /** The same by the bot of the salon; one of the two is null. */
  nextTelegramReminderAt: Date | null;
  /** A request: the SMS that the salon confirmed it will go out. */
  confirmationSms: boolean;
  /** The same, in the bot of the salon. */
  confirmationTelegram: boolean;
  /** The SMS about a new online booking goes out and carries the booking link. */
  bookedSmsWithLink: boolean;
}

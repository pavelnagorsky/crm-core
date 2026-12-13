/** What SMS the guest of a booking will get from now on, as the location is set up now. */
export interface BookingSmsOutlook {
  /** When the next reminder goes out; null when none will. */
  nextReminderAt: Date | null;
  /** A request: the SMS that the salon confirmed it will go out. */
  confirmationSms: boolean;
  /** The SMS about a new online booking goes out and carries the booking link. */
  bookedSmsWithLink: boolean;
}

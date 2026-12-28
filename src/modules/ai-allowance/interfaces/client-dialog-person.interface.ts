/** Who starts a dialogue, as far as the limits go. */
export interface ClientDialogPerson {
  /** Without a confirmed phone. */
  isGuest: boolean;
  /** ClientBotSettings.guestCapOff: the owner has lifted the limit of such people. They are still counted. */
  guestCapOff: boolean;
}

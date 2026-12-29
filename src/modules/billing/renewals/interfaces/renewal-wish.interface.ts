/** An owner has pressed a button with auto-renewal. */
export interface RenewalWish {
  /** The amount of the next charge the screen showed. */
  expectedAmount: string;
  consentVersion: string;
  userId: string;
  ip: string;
}

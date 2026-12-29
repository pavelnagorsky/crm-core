/** Why a payment link does not work before its time. */
export enum LinkRevokeReason {
  ByAdmin = 'by_admin',
  /** Another link for the same has been made. */
  Replaced = 'replaced',
  /** The plan, the agreed price or the country is another one now. */
  TermsChanged = 'terms_changed',
  PaidOtherwise = 'paid_otherwise',
}

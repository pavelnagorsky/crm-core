/** Why we closed a payment that nobody paid. The answer of a bank is an `OnlineDeclineReason`. */
export enum PaymentCloseReason {
  CanceledByOwner = 'canceled_by_owner',
  CanceledByAdmin = 'canceled_by_admin',
  /** The owner asked for something else. */
  Replaced = 'replaced',
  PlanChanged = 'plan_changed',
  TermsChanged = 'terms_changed',
  CountryChanged = 'country_changed',
  PaidOtherwise = 'paid_otherwise',
  BrandDeleted = 'brand_deleted',
  /** The administrator has switched the link off. */
  LinkRevoked = 'link_revoked',
  /** The provider did not open its page. */
  PageFailed = 'page_failed',
  /** The money has come and waits for a person. */
  MoneyNotApplied = 'money_not_applied',
}

export enum PaymentNextActionType {
  /** Offline: show the request number, a manager sends the payment details. */
  INSTRUCTIONS = 'INSTRUCTIONS',
  /** Online provider: send the owner to the payment page. */
  REDIRECT = 'REDIRECT',
  /** The payment is no longer pending. */
  NONE = 'NONE',
}

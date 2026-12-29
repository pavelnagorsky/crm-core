export enum PaymentNextActionType {
  /** To a manager: show the request number, a manager sends the payment details. */
  INSTRUCTIONS = 'INSTRUCTIONS',
  /** Online provider: send the owner to the payment page. */
  REDIRECT = 'REDIRECT',
  /** The same with a form instead of a link. */
  FORM_POST = 'FORM_POST',
  /** The payment is no longer pending, or its money is moving. */
  NONE = 'NONE',
}

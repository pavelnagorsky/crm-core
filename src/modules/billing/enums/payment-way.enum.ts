/** How a business wants to pay. */
export enum PaymentWay {
  /** On the page of a payment provider, now. */
  ONLINE = 'ONLINE',
  /** By an invoice: a manager sends the payment details. */
  MANUAL = 'MANUAL',
}

/** What decides whether a provider can take a payment. */
export interface OnlineSale {
  countryCode: string;
  currency: string;
}

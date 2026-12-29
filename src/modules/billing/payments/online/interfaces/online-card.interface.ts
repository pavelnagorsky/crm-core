/** All we ever know about a card. */
export interface OnlineCard {
  brand: string | null;
  last4: string | null;
  expiresMonth: number | null;
  expiresYear: number | null;
}

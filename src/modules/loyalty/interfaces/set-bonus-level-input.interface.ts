/** A new level of a client; the bonus account is created when the client has none. */
export interface SetBonusLevelInput {
  brandId: string;
  clientId: string;
  /** Brand currency, for a new account. */
  currency: string;
  /** Null - the first level: the dates go null too. */
  levelId: string | null;
  /** `YYYY-MM-DD` in the brand zone; null with the first level. */
  reachedOn: string | null;
  reviewOn: string | null;
}

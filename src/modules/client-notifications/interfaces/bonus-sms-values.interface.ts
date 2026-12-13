/** Values of an SMS about bonuses or a level, already formatted: see SMS_BONUS_TEXT_VARIABLES. */
export interface BonusSmsValues {
  /** Bonuses with the noun (`3 бонуса`), or the money left to keep a level (`600 BYN`). */
  amount?: string;
  /** The balance as a number: `123`. */
  balance?: string;
  /** The balance with the noun: `120 бонусов`. */
  balanceText?: string;
  /** `ДД.ММ.ГГГГ`. */
  date?: string;
  level?: string;
  /** What the level gives: `скидка 10% на услуги`. */
  reward?: string;
  /** First name of the referred client. */
  friend?: string;
  /** Link to the booking page of the location; empty when it has none. */
  link?: string;
}

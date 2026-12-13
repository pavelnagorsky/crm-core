/** What a client bonus email shows. Values are formatted: `250 бонусов`, `24 мая 2027`, `12,50 BYN`. */
export interface BonusEmailData {
  /** The location the email is sent from: its brand name and logo. */
  locationId: string;
  /** The bonus account the email is about. */
  accountId: string;
  recipientFirstName: string | null;
  /** Bonuses with the noun: the amount earned or the gift. */
  amount?: string;
  /** Balance with the noun. */
  balance?: string;
  /** The balance in money, null when the rate is unknown. */
  balanceMoney?: string | null;
  /** First name of the friend who came by the referral. */
  friend?: string;
  /** Burn day, level end or review day. */
  date?: string;
  level?: string;
  /** What the level gives: `скидка 5% на услуги`. */
  reward?: string;
  /** Money left to buy to keep the level. */
  remaining?: string;
  /** Booking page of the location; null without one: no button. */
  link: string | null;
}

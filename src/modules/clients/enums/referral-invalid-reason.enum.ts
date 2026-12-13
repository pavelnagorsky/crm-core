/** Why «Кто порекомендовал» was refused (400 REFERRAL_INVALID, docs/loyalty-stage2-api.md, section 7). */
export enum ReferralInvalidReason {
  /** The client cannot refer themselves. */
  SELF = 'SELF',
  /** Not a client of this brand. */
  OTHER_BRAND = 'OTHER_BRAND',
  /** A referrer needs the REFERRAL source. */
  SOURCE = 'SOURCE',
}

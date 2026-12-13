import { Client, ReferralRewardState } from '@prisma/client';

/** «Кто порекомендовал» on the client card (docs/loyalty-stage2-api.md, section 7). */
export interface ClientReferralView {
  referredBy: Pick<Client, 'id' | 'firstName' | 'lastName' | 'phone'> | null;
  /** Null without a referrer. */
  reward: {
    state: ReferralRewardState;
    /** PENDING: the reward of the program (null when it is off or 0); GRANTED: what was granted. */
    amount: number | null;
  } | null;
}

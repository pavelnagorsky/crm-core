import { ReferralRewardState } from '@prisma/client';

/** «Кто порекомендовал» of a client and the state of the referrer's reward (docs/loyalty-stage2-api.md, section 7). */
export interface ClientReferral {
  clientId: string;
  firstName: string;
  /** Null - nobody referred the client. */
  referredById: string | null;
  referralRewardState: ReferralRewardState | null;
}

import { ReferralRewardState } from '@prisma/client';

/** The referral columns a client create or update writes; absent - kept. */
export interface ClientReferralWrite {
  referredById?: string | null;
  referredAt?: Date | null;
  referralRewardState?: ReferralRewardState | null;
}

import { HttpStatus } from '@nestjs/common';
import { ReferralRewardState } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { ReferralInvalidReason } from '../enums/referral-invalid-reason.enum.js';
import { ClientReferralWrite } from '../interfaces/client-referral-write.interface.js';

/**
 * The referrer of a client after a create or an update (docs/loyalty-stage2-api.md, section 7).
 * The referrer exists only with the REFERRAL source: another source clears it, a referrer sent
 * with another source is 400 REFERRAL_INVALID `SOURCE`. A new referrer starts the reward: PENDING,
 * or NOT_NEW for a client who already had a completed visit; a GRANTED reward stays. Omitted keeps
 * the referrer. The caller checks the referrer is another client of the brand and tells whether
 * the client had a completed visit (needed only for a new referrer, see `isNewReferrer`).
 */
export function referralWrite(
  current: {
    referredById: string | null;
    referralRewardState: ReferralRewardState | null;
  },
  requested: string | null | undefined,
  source: TrafficSource | null,
  hasCompletedVisit: boolean,
  now: Date,
): ClientReferralWrite {
  if (source !== TrafficSource.REFERRAL) {
    if (requested)
      throw new AppException(ErrorCode.REFERRAL_INVALID, HttpStatus.BAD_REQUEST, {
        reason: ReferralInvalidReason.SOURCE,
      });
    return current.referredById
      ? { referredById: null, referredAt: null, referralRewardState: null }
      : {};
  }
  if (requested === undefined || requested === current.referredById) return {};
  if (requested === null)
    return { referredById: null, referredAt: null, referralRewardState: null };
  if (current.referralRewardState === ReferralRewardState.GRANTED)
    return { referredById: requested, referredAt: now };
  return {
    referredById: requested,
    referredAt: now,
    referralRewardState: hasCompletedVisit
      ? ReferralRewardState.NOT_NEW
      : ReferralRewardState.PENDING,
  };
}

/** A request that sets another referrer: only then the visits of the client matter. */
export function isNewReferrer(
  currentReferredById: string | null,
  requested: string | null | undefined,
): requested is string {
  return typeof requested === 'string' && requested !== currentReferredById;
}

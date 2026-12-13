import { ReferralRewardState } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { isNewReferrer, referralWrite } from './client-referral.rules.js';

const NOW = new Date('2026-12-13T12:00:00Z');
const none = { referredById: null, referralRewardState: null };

describe('referralWrite', () => {
  it('a new referrer starts the reward: pending, or not new after a visit', () => {
    expect(referralWrite(none, 'r1', TrafficSource.REFERRAL, false, NOW)).toEqual({
      referredById: 'r1',
      referredAt: NOW,
      referralRewardState: ReferralRewardState.PENDING,
    });
    expect(
      referralWrite(none, 'r1', TrafficSource.REFERRAL, true, NOW).referralRewardState,
    ).toBe(ReferralRewardState.NOT_NEW);
  });

  it('keeps a granted reward with another referrer, keeps an omitted or the same one', () => {
    const granted = { referredById: 'r1', referralRewardState: ReferralRewardState.GRANTED };
    expect(referralWrite(granted, 'r2', TrafficSource.REFERRAL, true, NOW)).toEqual({
      referredById: 'r2',
      referredAt: NOW,
    });
    expect(referralWrite(granted, undefined, TrafficSource.REFERRAL, true, NOW)).toEqual({});
    expect(referralWrite(granted, 'r1', TrafficSource.REFERRAL, true, NOW)).toEqual({});
  });

  it('another source clears the referrer, a referrer with another source is refused', () => {
    const set = { referredById: 'r1', referralRewardState: ReferralRewardState.PENDING };
    expect(referralWrite(set, undefined, TrafficSource.INSTAGRAM, false, NOW)).toEqual({
      referredById: null,
      referredAt: null,
      referralRewardState: null,
    });
    expect(referralWrite(none, undefined, null, false, NOW)).toEqual({});
    expect(() => referralWrite(none, 'r1', TrafficSource.INSTAGRAM, false, NOW)).toThrow(
      AppException,
    );
    expect(referralWrite(set, null, TrafficSource.REFERRAL, false, NOW)).toEqual({
      referredById: null,
      referredAt: null,
      referralRewardState: null,
    });
  });

  it('only another referrer needs the visits of the client', () => {
    expect(isNewReferrer(null, 'r1')).toBe(true);
    expect(isNewReferrer('r1', 'r1')).toBe(false);
    expect(isNewReferrer('r1', null)).toBe(false);
    expect(isNewReferrer('r1', undefined)).toBe(false);
  });
});

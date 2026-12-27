import { SubscriptionState } from '../../billing/enums/subscription-state.enum.js';
import { PlatformSubscriptionMark as Mark } from '../enums/platform-subscription-mark.enum.js';
import { subscriptionMark } from './subscription-mark.js';

describe('subscriptionMark', () => {
  it('is empty without a subscription', () => {
    expect(subscriptionMark(null)).toBe(Mark.NONE);
  });

  it.each([
    [SubscriptionState.TRIAL, false, Mark.TRIAL],
    [SubscriptionState.TRIAL, true, Mark.PAYING],
    [SubscriptionState.ACTIVE, true, Mark.PAYING],
    [SubscriptionState.ACTIVE, false, Mark.GIFTED],
    [SubscriptionState.PAST_DUE, false, Mark.GRACE],
    [SubscriptionState.EXPIRED, false, Mark.EXPIRED],
    [SubscriptionState.SUSPENDED, true, Mark.SUSPENDED],
  ])('%s, paying %s: %s', (state, isPaying, expected) => {
    expect(subscriptionMark({ state, isPaying })).toBe(expected);
  });
});

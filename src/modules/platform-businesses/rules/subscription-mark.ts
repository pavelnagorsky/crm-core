import { SubscriptionState } from '../../billing/enums/subscription-state.enum.js';
import { BrandSubscriptionState } from '../../billing/interfaces/brand-subscription-state.interface.js';
import { PlatformSubscriptionMark } from '../enums/platform-subscription-mark.enum.js';

export function subscriptionMark(
  subscription: Pick<BrandSubscriptionState, 'state' | 'isPaying'> | null,
): PlatformSubscriptionMark {
  switch (subscription?.state) {
    case undefined:
    case SubscriptionState.FREE:
      return PlatformSubscriptionMark.NONE;
    case SubscriptionState.SUSPENDED:
      return PlatformSubscriptionMark.SUSPENDED;
    case SubscriptionState.EXPIRED:
      return PlatformSubscriptionMark.EXPIRED;
    case SubscriptionState.PAST_DUE:
      return PlatformSubscriptionMark.GRACE;
    case SubscriptionState.TRIAL:
      return subscription!.isPaying
        ? PlatformSubscriptionMark.PAYING
        : PlatformSubscriptionMark.TRIAL;
    case SubscriptionState.ACTIVE:
      return subscription!.isPaying
        ? PlatformSubscriptionMark.PAYING
        : PlatformSubscriptionMark.GIFTED;
  }
}

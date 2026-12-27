import { PlatformBusinessStage } from '@prisma/client';
import { BrandSubscriptionState } from '../../billing/interfaces/brand-subscription-state.interface.js';
import { PlatformPrimaryAction } from '../enums/platform-primary-action.enum.js';
import { PlatformSubscriptionMark } from '../enums/platform-subscription-mark.enum.js';

interface PrimaryActionFacts {
  isDeleted: boolean;
  stage: PlatformBusinessStage;
  mark: PlatformSubscriptionMark;
  subscription: Pick<
    BrandSubscriptionState,
    'pendingPayments' | 'customPlanRequestedAt'
  > | null;
}

/** An upper line wins: money that already waits goes before anything the administrator could offer. */
export function primaryAction({
  isDeleted,
  stage,
  mark,
  subscription,
}: PrimaryActionFacts): PlatformPrimaryAction | null {
  if (isDeleted) return null;
  if (mark === PlatformSubscriptionMark.SUSPENDED)
    return PlatformPrimaryAction.RESUME;
  if (!subscription || mark === PlatformSubscriptionMark.NONE)
    return PlatformPrimaryAction.START_TRIAL;
  const { pendingPayments } = subscription;
  if (pendingPayments.some((payment) => !payment.detailsSentAt))
    return PlatformPrimaryAction.SEND_DETAILS;
  if (pendingPayments.length) return PlatformPrimaryAction.CONFIRM_PAYMENT;
  if (subscription.customPlanRequestedAt)
    return PlatformPrimaryAction.ASSIGN_TERMS;
  const isNew =
    stage === PlatformBusinessStage.NOT_LAUNCHED ||
    stage === PlatformBusinessStage.STARTING;
  return mark === PlatformSubscriptionMark.TRIAL && isNew
    ? PlatformPrimaryAction.CONTACT
    : PlatformPrimaryAction.RECORD_PAYMENT;
}

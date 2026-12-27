import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { PlatformSubscriptionMark } from '../../platform-businesses/enums/platform-subscription-mark.enum.js';
import { ON_THE_WAY_DAYS } from '../constants/analytics.constants.js';
import { AnalyticsJourneyStep as Step } from '../enums/analytics-journey-step.enum.js';
import { AnalyticsJourney } from '../interfaces/analytics-journey.interface.js';
import { idsOf } from './business-lists.js';

const DAY_MS = 86_400_000;
const isSetUp = ({ activity }: PlatformBusinessRow) =>
  Boolean(activity?.launchedAt);
const hasWorked = ({ activity }: PlatformBusinessRow) =>
  Boolean(activity?.everWorked);
const hasPaid = ({ subscription }: PlatformBusinessRow) =>
  Boolean(subscription?.moneyPaidUntil);

/** Who registered after this moment and has not paid is still on the way. */
export const onTheWaySince = (now: Date) =>
  new Date(now.getTime() - ON_THE_WAY_DAYS * DAY_MS);

/**
 * The people who registered by themselves. `businesses` are the ones they own, deleted ones too: a step counts when it was
 * ever reached. `withoutBusiness` and `young` of them (since `onTheWaySince`) count people who neither own a business nor
 * work in one: staff are not newcomers.
 */
export function newcomerJourney(
  businesses: readonly PlatformBusinessRow[],
  { withoutBusiness, young }: { withoutBusiness: number; young: number },
  now: Date,
): AnalyticsJourney {
  const byOwner = new Map<string, PlatformBusinessRow[]>();
  const deleted = (row: PlatformBusinessRow) => (row.deletedAt ? 1 : 0);
  // A living business stands for its owner before a deleted one, then the earliest.
  for (const row of [...businesses].sort(
    (a, b) =>
      deleted(a) - deleted(b) || a.createdAt.getTime() - b.createdAt.getTime(),
  ))
    byOwner.set(row.owner!.id, [...(byOwner.get(row.owner!.id) ?? []), row]);
  const people = [...byOwner.values()];
  const reached = (step: (row: PlatformBusinessRow) => boolean) =>
    people.filter((own) => own.some(step));
  const stuck = (
    passed: (row: PlatformBusinessRow) => boolean,
    next: (row: PlatformBusinessRow) => boolean,
  ) =>
    reached(passed).flatMap((own) => (own.some(next) ? [] : own.find(passed)!));

  const notPaid = stuck(hasWorked, hasPaid);
  const since = onTheWaySince(now);
  return {
    reached: {
      [Step.REGISTERED]: withoutBusiness + people.length,
      [Step.CREATED_BUSINESS]: people.length,
      [Step.SET_UP]: reached(isSetUp).length,
      [Step.WORKED]: reached(hasWorked).length,
      [Step.PAID]: reached(hasPaid).length,
    },
    onTheWay:
      young +
      people.filter(
        (own) => own[0].owner!.createdAt >= since && !own.some(hasPaid),
      ).length,
    withoutBusiness,
    notSetUp: idsOf(stuck(() => true, isSetUp)),
    notWorked: idsOf(stuck(isSetUp, hasWorked)),
    notPaid: idsOf(notPaid),
    notPaidOnTrial: notPaid.filter(
      (row) => row.subscriptionMark === PlatformSubscriptionMark.TRIAL,
    ).length,
  };
}

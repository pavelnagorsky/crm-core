import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';

export const NOW = new Date('2026-12-27T09:00:00Z');
export const ago = (days: number) =>
  new Date(NOW.getTime() - days * 86_400_000);

/** A living business that works and has never paid, on the trial of 30 days. */
export const businessRow = (id: string, over: object = {}) =>
  ({
    id,
    name: id,
    createdAt: ago(20),
    deletedAt: null,
    stage: 'WORKING',
    activity: null,
    profile: null,
    businessType: null,
    city: null,
    locations: [],
    staff: { people: 1 },
    owner: { id: `owner-${id}`, createdAt: ago(20) },
    subscription: null,
    subscriptionMark: 'TRIAL',
    ...over,
  }) as unknown as PlatformBusinessRow;

export const subscriptionOf = (over: object = {}) => ({
  subscription: {
    timezone: 'Europe/Minsk',
    accessEndsAt: ago(-10),
    paidUntil: null,
    moneyPaidUntil: null,
    isPaying: false,
    overLimit: false,
    billingPeriod: null,
    ...over,
  },
});

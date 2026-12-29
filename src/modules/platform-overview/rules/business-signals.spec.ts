import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import {
  paymentSignals,
  stageSignals,
  subscriptionSignals,
} from './business-signals.js';

const NOW = new Date('2026-12-27T09:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const reasons = (signals: { reason: string }[]) =>
  signals.map(({ reason }) => reason);
const business = (over: object = {}) =>
  ({
    id: 'a',
    createdAt: ago(60),
    stage: 'WORKING',
    activity: null,
    subscription: null,
    ...over,
  }) as PlatformBusinessRow;
const withSubscription = (over: object) =>
  business({
    subscription: {
      state: 'TRIAL',
      accessEndsAt: ago(-20),
      daysLeft: 20,
      billingPeriod: null,
      plan: null,
      customPlanRequestedAt: null,
      needsCustomPlan: false,
      overLimit: false,
      createdAt: ago(60),
      ...over,
    },
  });

describe('paymentSignals', () => {
  const payment = (over: object) =>
    ({
      id: 'p',
      status: 'PENDING',
      createdAt: ago(10),
      expiresAt: ago(-4),
      detailsSentAt: null,
      ...over,
    }) as never;

  it.each([
    ['a new request', {}, ['PAYMENT_REQUESTED']],
    ['details sent 2.9 days ago', { detailsSentAt: ago(2.9) }, []],
    ['details sent 3 days ago', { detailsSentAt: ago(3) }, ['PAYMENT_WAITING']],
    ['an expired one', { status: 'EXPIRED' }, ['PAYMENT_OVERDUE']],
  ])('%s', (_, over, expected) => {
    expect(reasons(paymentSignals(business(), [payment(over)], NOW))).toEqual(
      expected,
    );
  });
});

describe('subscriptionSignals', () => {
  it.each([
    ['trial, 8 days', { daysLeft: 8 }, []],
    ['trial, 7 days', { daysLeft: 7 }, ['ACCESS_ENDING']],
    [
      'a month, 8 days',
      { state: 'ACTIVE', billingPeriod: 'MONTH', daysLeft: 8 },
      [],
    ],
    [
      'a year, 30 days',
      { state: 'ACTIVE', billingPeriod: 'YEAR', daysLeft: 30 },
      ['ACCESS_ENDING'],
    ],
    [
      '«Сеть» by month, 30 days',
      {
        state: 'ACTIVE',
        billingPeriod: 'MONTH',
        plan: { id: 'n', pricingMode: 'CUSTOM' },
        daysLeft: 30,
      },
      ['ACCESS_ENDING'],
    ],
    ['grace', { state: 'PAST_DUE', daysLeft: 2 }, ['ACCESS_ENDED']],
    [
      'ends, but the card will be charged',
      { state: 'ACTIVE', daysLeft: 1, isRenewalExpected: true },
      [],
    ],
    [
      'grace, the card is tried again',
      { state: 'PAST_DUE', daysLeft: 2, isRenewalExpected: true },
      [],
    ],
    ['expired', { state: 'EXPIRED', daysLeft: null }, ['ACCESS_ENDED']],
    [
      'suspended',
      { state: 'SUSPENDED', overLimit: true, customPlanRequestedAt: NOW },
      [],
    ],
    [
      'too big for the plans, 14 days',
      { needsCustomPlan: true, daysLeft: 14 },
      ['NEEDS_NETWORK'],
    ],
    [
      'too big for the plans, 15 days',
      { needsCustomPlan: true, daysLeft: 15 },
      [],
    ],
    [
      'too big and already asked',
      { needsCustomPlan: true, daysLeft: 14, customPlanRequestedAt: NOW },
      ['NETWORK_REQUESTED'],
    ],
    [
      'over the limit',
      { state: 'ACTIVE', billingPeriod: 'MONTH', overLimit: true },
      ['OVER_LIMIT'],
    ],
  ])('%s', (_, over, expected) => {
    expect(reasons(subscriptionSignals(withSubscription(over)))).toEqual(
      expected,
    );
  });
});

describe('stageSignals', () => {
  it.each([
    [2.9, []],
    [3, ['NOT_LAUNCHED']],
    [21, ['NOT_LAUNCHED']],
    [21.1, []],
  ])('not launched, %s days old', (days, expected) => {
    const row = business({ stage: 'NOT_LAUNCHED', createdAt: ago(days) });
    expect(reasons(stageSignals(row, NOW))).toEqual(expected);
  });

  it.each([
    [6.9, null, []],
    [7, null, ['NO_BOOKINGS']],
    [7, ago(1), []],
    [22, null, []],
  ])('set up %s days ago, first activity %s', (days, first, expected) => {
    const row = business({
      stage: 'STARTING',
      activity: { launchedAt: ago(days), firstActivityAt: first },
    });
    expect(reasons(stageSignals(row, NOW))).toEqual(expected);
  });

  it('names a quiet business by the day it went quiet', () => {
    const row = business({ stage: 'QUIET', activity: { stageSince: ago(4) } });
    expect(stageSignals(row, NOW)).toMatchObject([
      { reason: 'QUIET', marker: ago(4).toISOString() },
    ]);
  });

  it('says nothing about a suspended business', () => {
    const row = {
      ...withSubscription({ state: 'SUSPENDED' }),
      stage: 'QUIET',
      activity: { stageSince: ago(4) },
    } as never;
    expect(stageSignals(row, NOW)).toEqual([]);
  });
});

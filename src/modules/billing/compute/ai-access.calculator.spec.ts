import { AiFeature, BillingPlanPricingMode } from '@prisma/client';
import { AiAccessCalculator } from './ai-access.calculator.js';

type Subscription = NonNullable<
  Parameters<typeof AiAccessCalculator.compute>[1]
>;

const NOW = new Date('2026-12-24T12:00:00Z');
const { TEAM_ASSISTANT } = AiFeature;
const { STANDARD, CUSTOM } = BillingPlanPricingMode;
const paid: Subscription = {
  trialStartedAt: new Date('2026-12-01T10:00:00Z'),
  trialEndsAt: new Date('2026-12-31T21:00:00Z'),
  paidUntil: new Date('2027-06-01T00:00:00Z'),
  aiMonthlyRequests: null,
  timezone: 'Europe/Minsk',
  plan: { aiMonthlyRequests: 1_000, pricingMode: STANDARD },
};
const compute = (
  patch: Partial<Subscription> = {},
  { blocked = false, now = NOW } = {},
) =>
  AiAccessCalculator.compute(
    TEAM_ASSISTANT,
    { ...paid, ...patch },
    blocked,
    now,
  );

describe('AiAccessCalculator', () => {
  it('a month of the plan in the time zone of the brand', () => {
    expect(compute()).toEqual({
      on: true,
      limit: 1_000,
      hasPaid: true,
      isOwnLimit: false,
      period: '2026-12',
      renewsOn: '2027-01-01',
    });
    expect(
      compute({}, { now: new Date('2026-12-31T21:30:00Z') }),
    ).toMatchObject({ period: '2027-01', renewsOn: '2027-02-01' });
  });

  it('one allowance until the first payment, however long the trial is', () => {
    expect(compute({ paidUntil: null })).toEqual({
      on: true,
      limit: 100,
      hasPaid: false,
      isOwnLimit: false,
      period: 'trial',
      renewsOn: null,
    });
  });

  it('nothing until the payment for a brand that got no trial of Klendo', () => {
    const skipped = { trialEndsAt: new Date('2026-11-30T21:00:00Z') };
    expect(compute({ ...skipped, paidUntil: null })).toMatchObject({
      on: true,
      limit: 0,
      period: 'trial',
    });
    expect(compute(skipped)).toMatchObject({ limit: 1_000 });
  });

  it('an own limit wins over the plan and the trial; 0 turns the AI off', () => {
    expect(compute({ aiMonthlyRequests: 5_000 })).toMatchObject({
      limit: 5_000,
      isOwnLimit: true,
    });
    expect(compute({ aiMonthlyRequests: 50, paidUntil: null })).toMatchObject({
      limit: 50,
      isOwnLimit: true,
      hasPaid: false,
      period: '2026-12',
    });
    expect(compute({ aiMonthlyRequests: 0 })).toEqual({ on: false });
  });

  it('off for a closed business and without a subscription', () => {
    expect(compute({}, { blocked: true })).toEqual({ on: false });
    expect(
      AiAccessCalculator.compute(TEAM_ASSISTANT, null, false, NOW),
    ).toEqual({ on: false });
  });

  it.each([
    [{ aiMonthlyRequests: 700, pricingMode: CUSTOM }, 700],
    [{ aiMonthlyRequests: null, pricingMode: CUSTOM }, 3_000],
    [{ aiMonthlyRequests: null, pricingMode: STANDARD }, 300],
    [null, 300],
  ])('the number of the plan %j: %i', (plan, limit) => {
    expect(AiAccessCalculator.planLimit(TEAM_ASSISTANT, plan)).toBe(limit);
  });
});

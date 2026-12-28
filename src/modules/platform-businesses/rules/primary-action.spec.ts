import { PlatformBusinessStage } from '@prisma/client';
import { OpenPayment } from '../../billing/interfaces/open-payment.interface.js';
import { PlatformPrimaryAction as Action } from '../enums/platform-primary-action.enum.js';
import { PlatformSubscriptionMark as Mark } from '../enums/platform-subscription-mark.enum.js';
import { primaryAction } from './primary-action.js';

const NOW = new Date('2026-12-27T09:00:00Z');
const payment = (detailsSentAt: Date | null) =>
  ({ id: 'p', detailsSentAt }) as OpenPayment;
const facts = (over: Partial<Parameters<typeof primaryAction>[0]> = {}) => ({
  isDeleted: false,
  stage: PlatformBusinessStage.WORKING,
  mark: Mark.PAYING,
  subscription: { pendingPayments: [], customPlanRequestedAt: null },
  ...over,
});

describe('primaryAction', () => {
  it('offers nothing for a deleted business', () => {
    expect(primaryAction(facts({ isDeleted: true }))).toBeNull();
  });

  it('puts a suspended business before its payments', () => {
    expect(
      primaryAction(
        facts({
          mark: Mark.SUSPENDED,
          subscription: {
            pendingPayments: [payment(null)],
            customPlanRequestedAt: NOW,
          },
        }),
      ),
    ).toBe(Action.RESUME);
  });

  it('starts a trial without a subscription', () => {
    expect(primaryAction(facts({ mark: Mark.NONE, subscription: null }))).toBe(
      Action.START_TRIAL,
    );
  });

  it.each([
    ['no details sent', [payment(null)], Action.SEND_DETAILS],
    ['one of two sent', [payment(NOW), payment(null)], Action.SEND_DETAILS],
    ['all sent', [payment(NOW)], Action.CONFIRM_PAYMENT],
    ['no requests', [], Action.ASSIGN_TERMS],
  ])('goes through the requests: %s', (_, pendingPayments, expected) => {
    expect(
      primaryAction(
        facts({
          subscription: { pendingPayments, customPlanRequestedAt: NOW },
        }),
      ),
    ).toBe(expected);
  });

  it.each([
    [Mark.TRIAL, PlatformBusinessStage.NOT_LAUNCHED, Action.CONTACT],
    [Mark.TRIAL, PlatformBusinessStage.STARTING, Action.CONTACT],
    [Mark.TRIAL, PlatformBusinessStage.WORKING, Action.RECORD_PAYMENT],
    [Mark.TRIAL, PlatformBusinessStage.QUIET, Action.RECORD_PAYMENT],
    [Mark.PAYING, PlatformBusinessStage.STARTING, Action.RECORD_PAYMENT],
    [Mark.EXPIRED, PlatformBusinessStage.NOT_LAUNCHED, Action.RECORD_PAYMENT],
  ])('%s and %s: %s', (mark, stage, expected) => {
    expect(primaryAction(facts({ mark, stage }))).toBe(expected);
  });
});

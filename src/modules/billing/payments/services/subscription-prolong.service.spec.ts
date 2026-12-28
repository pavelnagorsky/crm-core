import { BadRequestException } from '@nestjs/common';
import {
  BillingPeriod,
  SubscriptionEventType,
  SubscriptionPaymentProvider,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { BillingActors } from '../../constants/billing-actors.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { memoryBilling } from '../../testing/memory-billing.js';
import {
  minsk,
  START,
  subscription,
  withoutPrices,
} from '../../testing/subscription.fixtures.js';

const NOW = new Date('2026-12-10T09:00:00Z');
const reason = { reason: 'сбой', actor: BillingActors.admin('admin-1') };

const paid = (paidUntil: string) =>
  subscription({
    planId: START.id,
    plan: withoutPrices(START),
    billingPeriod: BillingPeriod.MONTH,
    trialEndsAt: minsk('2026-10-01'),
    paidUntil: minsk(paidUntil),
    accessEndsAt: minsk(paidUntil),
  });

describe('SubscriptionProlongService', () => {
  it.each([
    [
      'a running trial',
      subscription({
        trialEndsAt: minsk('2026-12-20'),
        accessEndsAt: minsk('2026-12-20'),
      }),
      '2026-12-25',
      true,
    ],
    [
      'an ended trial goes on from today, a plan without a payment too',
      subscription({ planId: START.id, plan: withoutPrices(START) }),
      '2026-12-15',
      true,
    ],
    ['a paid period', paid('2027-01-01'), '2027-01-06', false],
    [
      'a paid period in its grace days',
      paid('2026-12-09'),
      '2026-12-14',
      false,
    ],
    ['a period that ended', paid('2026-11-01'), '2026-12-15', false],
  ])('5 days: %s', async (_, current, end, isTrial) => {
    const m = memoryBilling(current, NOW);
    const preview = await m.prolongs.preview('brand-1', { days: 5 }, NOW);
    expect(m.store.events).toHaveLength(0);
    expect(m.store.payments.size).toBe(0);

    const result = await m.prolongs.prolong(
      'brand-1',
      { days: 5, ...reason, knownAccessEndsAt: m.current().accessEndsAt },
      NOW,
    );
    expect(result).toEqual(preview);
    expect(result.isTrial).toBe(isTrial);
    expect(result.accessEndsAt).toEqual(minsk(end));
    expect(m.current().accessEndsAt).toEqual(minsk(end));
    expect(m.store.events.map(({ type }) => type)).toEqual([
      isTrial
        ? SubscriptionEventType.TRIAL_EXTENDED
        : SubscriptionEventType.PERIOD_EXTENDED,
    ]);
    // Whoever watches for a client who came back hears of both.
    expect(m.publisher.publish.mock.calls[0][1].type).toBe(
      isTrial ? 'billing.trial-extended' : 'billing.payment-received',
    );
  });

  it.each([
    ['the trial', subscription()],
    ['the paid period', paid('2027-01-01')],
  ])('until a date: %s', async (_, current) => {
    const m = memoryBilling(current, NOW);
    const until = { until: '2027-02-01' };
    const preview = await m.prolongs.preview('brand-1', until, NOW);
    await m.prolongs.prolong(
      'brand-1',
      { ...until, ...reason, knownAccessEndsAt: m.current().accessEndsAt },
      NOW,
    );
    expect(m.current().accessEndsAt).toEqual(minsk('2027-02-01'));
    expect(preview).toMatchObject({
      accessEndsAt: minsk('2027-02-01'),
      lastAccessDate: '2027-01-31',
    });
  });

  it('a gift is a payment of 0 and leaves the open request: it is still to be paid', async () => {
    const m = memoryBilling(paid('2027-01-01'), NOW);
    const request = await m.request();
    await m.prolongs.prolong(
      'brand-1',
      { days: 5, ...reason, knownAccessEndsAt: m.current().accessEndsAt },
      NOW,
    );
    const payments = [...m.store.payments.values()];
    expect(payments.find(({ id }) => id === request.id)!.status).toBe(
      SubscriptionPaymentStatus.PENDING,
    );
    const gift = payments.find(({ id }) => id !== request.id)!;
    expect(gift).toMatchObject({
      provider: SubscriptionPaymentProvider.COMPLIMENTARY,
      status: SubscriptionPaymentStatus.PAID,
      currency: 'BYN',
      adminNote: 'сбой',
    });
    expect(gift.amount.toFixed(2)).toBe('0.00');
  });

  it('the same days sent twice are added once', async () => {
    const m = memoryBilling(paid('2027-01-01'), NOW);
    const input = {
      days: 5,
      ...reason,
      knownAccessEndsAt: m.current().accessEndsAt,
    };
    await m.prolongs.prolong('brand-1', input, NOW);
    await expect(
      m.prolongs.prolong('brand-1', input, NOW),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.SUBSCRIPTION_CHANGED.code,
    });
    expect(m.current().accessEndsAt).toEqual(minsk('2027-01-06'));
  });

  it('a gift never counts as paid with money', async () => {
    const m = memoryBilling(paid('2027-01-01'), NOW);
    await m.prolongs.prolong(
      'brand-1',
      { days: 5, ...reason, knownAccessEndsAt: m.current().accessEndsAt },
      NOW,
    );
    expect((await m.money.paidUntil([m.current()])).size).toBe(0);
  });

  it.each([
    [{}],
    [{ days: 3, until: '2027-01-01' }],
    // Not later than the end it has.
    [{ until: '2026-12-01' }],
  ])('refuses %o, in a dry run too', async (length) => {
    const current = subscription({
      trialEndsAt: minsk('2026-12-20'),
      accessEndsAt: minsk('2026-12-20'),
    });
    const m = memoryBilling(current, NOW);
    await expect(
      m.prolongs.preview('brand-1', length, NOW),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      m.prolongs.prolong(
        'brand-1',
        { ...length, ...reason, knownAccessEndsAt: m.current().accessEndsAt },
        NOW,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(m.store.events).toHaveLength(0);
  });
});

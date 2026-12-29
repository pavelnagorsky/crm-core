import {
  BillingPeriod,
  Prisma,
  SubscriptionEventType,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { MoneyStep } from '../interfaces/money-step.type.js';
import { AI_PACKS } from '../testing/ai-addon.fixtures.js';
import { minsk, TZ } from '../testing/subscription.fixtures.js';
import {
  aiMonthlyIncome,
  isOnGiftedDays,
  isPaying,
  moneyPaidUntil,
  moneyStep,
  monthlyIncome,
  notBoughtAt,
  notRenewedAt,
  sumByCurrency,
} from './platform-money.rules.js';

const TRIAL_END = minsk('2026-01-01');
const paid = (at: string, periodEnd: string): MoneyStep => ({
  at: minsk(at),
  periodEnd: minsk(periodEnd),
});
const changed = (at: string, before: string, after: string): MoneyStep => ({
  at: minsk(at),
  paidUntilBefore: minsk(before),
  paidUntilAfter: minsk(after),
});
const until = (steps: MoneyStep[], trialEndsAt = TRIAL_END) =>
  moneyPaidUntil(steps, trialEndsAt);
const YEAR = paid('2026-01-01', '2027-01-01');

describe('moneyPaidUntil', () => {
  it('is null without a payment, whatever the changes of the plan', () => {
    expect(until([])).toBeNull();
    expect(
      until([changed('2026-02-01', '2026-03-01', '2026-02-15')]),
    ).toBeNull();
  });

  it('is the end of the last payment', () => {
    expect(until([YEAR, paid('2026-12-20', '2027-02-01')])).toEqual(
      minsk('2027-02-01'),
    );
  });

  it('ends where a refund has left it, and a later payment counts anew', () => {
    const back = (moneyPaidUntil: Date | null) => ({
      at: minsk('2026-03-05'),
      moneyPaidUntil,
    });
    expect(until([YEAR, back(minsk('2026-04-01'))])).toEqual(
      minsk('2026-04-01'),
    );
    expect(until([YEAR, back(null)])).toBeNull();
    expect(until([YEAR, back(null), paid('2026-06-01', '2026-07-01')])).toEqual(
      minsk('2026-07-01'),
    );
  });

  it('a refund that has left the access as it was is not a step', () => {
    const step = (payload: object) =>
      moneyStep({
        type: SubscriptionEventType.PAYMENT_REFUNDED,
        payload: payload as never,
        createdAt: minsk('2026-03-05'),
      });
    const until = minsk('2026-04-01');
    expect(step({ purpose: 'PLAN' })).toBeNull();
    expect(
      step({ purpose: 'AI_CLIENT_BOOKING', moneyPaidUntil: null }),
    ).toBeNull();
    expect(
      step({ purpose: 'PLAN', moneyPaidUntil: until.toISOString() }),
    ).toEqual({ at: minsk('2026-03-05'), moneyPaidUntil: until });
  });

  it('follows a change of the plan when nothing was given for free', () => {
    expect(
      until([YEAR, changed('2026-07-01', '2027-01-01', '2026-10-01')]),
    ).toEqual(minsk('2026-10-01'));
  });

  it('gifted days after the paid ones do not become paid: only their share of the change goes on', () => {
    // 100 paid and 100 gifted days, the new plan costs twice as much: 50 and 50.
    const steps = [
      paid('2026-01-01', '2026-04-11'),
      changed('2026-01-01', '2026-07-20', '2026-04-11'),
    ];
    expect(until(steps)).toEqual(minsk('2026-02-20'));
  });

  it('a gift after the change of the plan does not move it', () => {
    const steps = [YEAR, changed('2026-07-01', '2027-01-01', '2026-10-01')];
    // The gift itself (PERIOD_EXTENDED) is not a step; the next change sees it in both ends.
    expect(
      until([...steps, changed('2026-10-05', '2026-12-01', '2026-11-01')]),
    ).toEqual(minsk('2026-10-01'));
  });

  it('a change after the paid term is over does not bring it back', () => {
    const steps = [
      paid('2026-01-01', '2026-02-01'),
      changed('2026-02-10', '2026-03-01', '2026-06-01'),
    ];
    expect(until(steps)).toEqual(minsk('2026-02-01'));
  });

  it('a change exactly at the end of the paid term keeps it', () => {
    const steps = [
      paid('2026-01-01', '2026-02-01'),
      changed('2026-02-01', '2026-03-01', '2026-06-01'),
    ];
    expect(until(steps)).toEqual(minsk('2026-02-01'));
  });

  it('days of the trial are not converted: the rest counts from its end', () => {
    // Paid for 28 days after the trial; twice as dear: 14.
    const steps = [
      paid('2026-01-10', '2026-03-01'),
      changed('2026-01-15', '2026-03-01', '2026-02-15'),
    ];
    expect(until(steps, minsk('2026-02-01'))).toEqual(minsk('2026-02-15'));
  });

  it('a plan assigned without a conversion keeps the date', () => {
    expect(
      until([YEAR, changed('2026-07-01', '2027-02-01', '2027-02-01')]),
    ).toEqual(minsk('2027-01-01'));
  });

  it('a payment after a change starts anew', () => {
    const steps = [
      YEAR,
      changed('2026-07-01', '2027-01-01', '2026-10-01'),
      paid('2026-09-20', '2026-11-01'),
    ];
    expect(until(steps)).toEqual(minsk('2026-11-01'));
  });
});

describe('moneyStep', () => {
  const event = (type: SubscriptionEventType, payload: object) =>
    moneyStep({
      type,
      payload: payload as Prisma.JsonObject,
      createdAt: minsk('2026-05-01'),
    });
  const periodEnd = minsk('2026-06-01').toISOString();

  it('reads a payment for the plan and leaves out a payment for the AI', () => {
    const type = SubscriptionEventType.PAYMENT_APPLIED;
    expect(
      event(type, { purpose: SubscriptionPaymentPurpose.PLAN, periodEnd }),
    ).toEqual({ at: minsk('2026-05-01'), periodEnd: minsk('2026-06-01') });
    expect(
      event(type, {
        purpose: SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
        periodEnd,
      }),
    ).toBeNull();
  });

  it('gifted days are not a step', () => {
    expect(
      event(SubscriptionEventType.PERIOD_EXTENDED, {
        purpose: SubscriptionPaymentPurpose.PLAN,
        periodEnd,
      }),
    ).toBeNull();
  });
});

describe('who pays', () => {
  const NOW = minsk('2026-06-01');

  it('a paid year with a gift after it still pays', () => {
    const money = until([paid('2025-06-15', '2026-06-15')]);
    expect(isPaying(money, NOW)).toBe(true);
    expect(
      isOnGiftedDays(
        { paidUntil: minsk('2026-06-22'), moneyPaidUntil: money },
        NOW,
      ),
    ).toBe(false);
  });

  it.each([
    ['never paid', null, true],
    ['the paid term is over', minsk('2026-05-20'), true],
    ['the paid term ends at this very moment', NOW, true],
  ])('a gift counts as gifted days: %s', (_, moneyPaid, gifted) => {
    expect(isPaying(moneyPaid, NOW)).toBe(false);
    expect(
      isOnGiftedDays(
        { paidUntil: minsk('2026-06-10'), moneyPaidUntil: moneyPaid },
        NOW,
      ),
    ).toBe(gifted);
  });

  it('nobody is on gifted days after their end', () => {
    expect(isOnGiftedDays({ paidUntil: NOW, moneyPaidUntil: null }, NOW)).toBe(
      false,
    );
  });
});

describe('who left', () => {
  const END = minsk('2026-06-01');
  const facts = {
    timezone: TZ,
    accessEndsAt: END,
    paidUntil: END,
    moneyPaidUntil: END,
  };

  it('«Не продлил» from the 14th day after the paid period', () => {
    expect(notRenewedAt(facts, null)).toEqual(minsk('2026-06-15'));
  });

  it('«Не продлевает» makes it at once, but not before the access ends', () => {
    expect(notRenewedAt(facts, minsk('2026-05-20'))).toEqual(END);
    const marked = minsk('2026-06-05');
    expect(notRenewedAt(facts, marked)).toEqual(marked);
    // A late mark changes nothing: the business was lost already.
    expect(notRenewedAt(facts, minsk('2026-08-01'))).toEqual(
      minsk('2026-06-15'),
    );
  });

  it('who paid once is never «Не купил», who did not is never «Не продлил»', () => {
    expect(notBoughtAt(facts)).toBeNull();
    expect(notRenewedAt({ ...facts, moneyPaidUntil: null }, END)).toBeNull();
  });

  it('«Не купил» 14 days after the access ends, gifted days included', () => {
    const never = { ...facts, moneyPaidUntil: null };
    expect(notBoughtAt(never)).toEqual(minsk('2026-06-15'));
    // A gift moved the end of the access: not lost yet.
    const gifted = { ...never, accessEndsAt: minsk('2026-06-10') };
    expect(notBoughtAt(gifted)).toEqual(minsk('2026-06-24'));
  });
});

describe('regular income', () => {
  const amount = (value: string) => new Prisma.Decimal(value);
  const ai = (
    dialogs: number,
    billingPeriod: BillingPeriod | null,
    addon: { customDialogs: number; customPrice: Prisma.Decimal } | null = null,
  ) =>
    sumByCurrency([
      aiMonthlyIncome(
        {
          subscription: { countryCode: 'BY' },
          addon,
          month: {
            brandId: 'brand-1',
            dialogs,
            payment: { billingPeriod, currency: 'BYN', amount: amount('600') },
          },
        },
        AI_PACKS,
      ),
    ])[0].amount.toFixed(2);

  it('a year is a twelfth; the total is rounded once, currencies stay apart', () => {
    const year = monthlyIncome(
      { currency: 'BYN', amount: amount('100') },
      BillingPeriod.YEAR,
    );
    const totals = sumByCurrency([
      ...Array<typeof year>(12).fill(year),
      monthlyIncome(
        { currency: 'KZT', amount: amount('9000') },
        BillingPeriod.MONTH,
      ),
    ]);
    expect(
      totals.map((item) => [item.currency, item.amount.toFixed(2)]),
    ).toEqual([
      ['BYN', '100.00'],
      ['KZT', '9000.00'],
    ]);
  });

  it('a pack of the AI counts by its price, not by the payment', () => {
    expect(ai(150, BillingPeriod.MONTH)).toBe('29.00');
    expect(ai(500, BillingPeriod.YEAR)).toBe('57.50');
  });

  it('the own price wins; its year was agreed by hand, so the payment counts', () => {
    const own = { customDialogs: 150, customPrice: amount('20') };
    expect(ai(150, BillingPeriod.MONTH, own)).toBe('20.00');
    expect(ai(150, BillingPeriod.YEAR, own)).toBe('50.00');
  });

  it('a pack without a price counts by the payment', () => {
    expect(ai(777, BillingPeriod.YEAR)).toBe('50.00');
  });
});

import { PaymentRefundAccess, Prisma } from '@prisma/client';
import { PaidSpan } from '../../../interfaces/paid-span.interface.js';
import { minsk, TZ } from '../../../testing/subscription.fixtures.js';
import { PlanRefundCalculator } from './plan-refund.calculator.js';
import { RefundAmountCalculator } from './refund-amount.calculator.js';

const { MONTH_END, REMOVE, KEEP } = PaymentRefundAccess;
const money = (value: string) => new Prisma.Decimal(value);

const span = (
  paymentId: string,
  startsOn: string,
  endsOn: string,
  price: string | null = '29.00',
): PaidSpan => ({
  paymentId,
  monthlyPrice: price === null ? null : money(price),
  startsAt: minsk(startsOn),
  endsAt: minsk(endsOn),
});

const started = (spans: PaidSpan[], letter: string, paymentId = 'a') =>
  PlanRefundCalculator.startedMonths(spans, paymentId, minsk(letter), TZ);

const back = (spans: PaidSpan[], letter: string, paid: string) =>
  RefundAmountCalculator.of(
    money(paid),
    started(spans, letter),
    money('0'),
  ).amount.toFixed(2);

const cut = (
  spans: PaidSpan[],
  access: PaymentRefundAccess,
  letter: string,
  now = letter,
) =>
  PlanRefundCalculator.cut(
    spans,
    'a',
    access,
    started(spans, letter),
    minsk(now),
    TZ,
  );

describe('a refund of a payment for the plan', () => {
  const year = [span('a', '2027-01-10', '2028-01-10')];

  it('a year: the started months go at the price of a month', () => {
    expect(back(year, '2027-01-10', '290')).toBe('261.00');
    expect(back(year, '2027-02-09', '290')).toBe('261.00');
    expect(back(year, '2027-02-10', '290')).toBe('232.00');
  });

  it('never less than nothing', () => {
    expect(back(year, '2027-12-31', '290')).toBe('0.00');
  });

  it('days that have not begun are returned whole', () => {
    expect(back(year, '2027-01-09', '290')).toBe('290.00');
  });

  it('a month in the middle has begun: nothing by the rule', () => {
    expect(
      back([span('a', '2027-01-10', '2027-02-10')], '2027-01-20', '29'),
    ).toBe('0.00');
  });

  it('what is known by no days is counted by hand', () => {
    expect(
      back([span('b', '2027-01-10', '2027-02-10')], '2027-01-20', '29'),
    ).toBe('0.00');
  });

  it('what was returned before is not returned again', () => {
    expect(
      RefundAmountCalculator.of(
        money('290'),
        started(year, '2027-01-10'),
        money('200'),
      ).amount.toFixed(2),
    ).toBe('61.00');
  });

  it('after a change of the plan each month has its own price', () => {
    const spans = [
      span('a', '2027-01-10', '2027-03-15'),
      span('a', '2027-03-15', '2027-08-10', '58.00'),
    ];
    const { lines, amount } = RefundAmountCalculator.of(
      money('290'),
      started(spans, '2027-04-20'),
      money('0'),
    );
    expect(
      lines.map(({ months, price }) => [months, price.toFixed(2)]),
    ).toEqual([
      [3, '29.00'],
      [1, '58.00'],
    ]);
    expect(amount.toFixed(2)).toBe('145.00');
  });

  it('months of the 31st end with the short ones and come back', () => {
    const months = started(
      [span('a', '2027-01-31', '2027-07-31')],
      '2027-04-15',
    )!;
    expect(months.map(({ endsAt }) => endsAt)).toEqual([
      minsk('2027-02-28'),
      minsk('2027-03-31'),
      minsk('2027-04-30'),
    ]);
  });

  describe('the access', () => {
    const spans = [
      span('before', '2026-12-10', '2027-01-10'),
      ...year,
      span('after', '2028-01-10', '2028-02-10'),
      span('gift', '2028-02-10', '2028-02-15', null),
    ];

    it('to the end of the started month, what is paid after it follows', () => {
      expect(cut(spans, MONTH_END, '2027-02-20')).toEqual([
        span('before', '2026-12-10', '2027-01-10'),
        span('a', '2027-01-10', '2027-03-10'),
        span('after', '2027-03-10', '2027-04-10'),
        span('gift', '2027-04-10', '2027-04-15', null),
      ]);
    });

    it('removed: what is paid after it starts today, not in the past', () => {
      expect(cut(spans, REMOVE, '2027-02-20')).toEqual([
        span('before', '2026-12-10', '2027-01-10'),
        span('after', '2027-02-20', '2027-03-23'),
        span('gift', '2027-03-23', '2027-03-28', null),
      ]);
    });

    it('that has not begun: the chain closes up at its start', () => {
      expect(
        cut(
          [...year, span('b', '2028-01-10', '2028-02-10')],
          MONTH_END,
          '2027-01-05',
        ),
      ).toEqual([span('b', '2027-01-10', '2027-02-10')]);
    });

    it('kept: nothing changes', () => {
      expect(cut(spans, KEEP, '2027-02-20')).toEqual(spans);
    });
  });
});

import { Prisma } from '@prisma/client';
import { PaidSpan } from '../interfaces/paid-span.interface.js';
import { minsk, TZ } from '../testing/subscription.fixtures.js';
import { PaidSpanCalculator } from './paid-span.calculator.js';

const span = (
  paymentId: string,
  startsOn: string,
  endsOn: string,
  price: string | null = '29.00',
): PaidSpan => ({
  paymentId,
  monthlyPrice: price === null ? null : new Prisma.Decimal(price),
  startsAt: minsk(startsOn),
  endsAt: minsk(endsOn),
});

const convert = (
  spans: PaidSpan[],
  now: string,
  paidUntil: string,
  price: string | null = '58.00',
) =>
  PaidSpanCalculator.convert(spans, {
    from: new Date(now),
    paidUntil: minsk(paidUntil),
    monthlyPrice: price === null ? null : new Prisma.Decimal(price),
    timezone: TZ,
  });

describe('PaidSpanCalculator.convert', () => {
  it('the used days keep the old price, the rest is shorter and dearer', () => {
    expect(
      convert(
        [span('a', '2027-01-01', '2027-01-31')],
        '2027-01-11T00:00:00+03:00',
        '2027-01-21',
      ),
    ).toEqual([
      span('a', '2027-01-01', '2027-01-11'),
      span('a', '2027-01-11', '2027-01-21', '58.00'),
    ]);
  });

  it('payments ahead keep their order and follow each other to the new end', () => {
    const converted = convert(
      [
        span('a', '2027-01-01', '2027-01-31'),
        span('gift', '2027-01-31', '2027-02-10', null),
        span('b', '2027-02-10', '2027-03-12'),
      ],
      '2027-01-11T15:00:00+03:00',
      '2027-02-10',
    );
    expect(converted.map(({ paymentId }) => paymentId)).toEqual([
      'a',
      'a',
      'gift',
      'b',
    ]);
    expect(converted[2].monthlyPrice).toBeNull();
    expect(converted.at(-1)!.endsAt).toEqual(minsk('2027-02-10'));
    for (let i = 1; i < converted.length; i += 1)
      expect(converted[i].startsAt).toEqual(converted[i - 1].endsAt);
  });

  it('a payment that starts later is not cut', () => {
    expect(
      convert(
        [span('a', '2027-02-01', '2027-03-01')],
        '2027-02-01T00:00:00+03:00',
        '2027-02-15',
      ),
    ).toEqual([span('a', '2027-02-01', '2027-02-15', '58.00')]);
  });

  it('a plan without a price of a month: by the days that are left', () => {
    const [, rest] = convert(
      [span('a', '2027-01-01', '2027-01-31')],
      '2027-01-11T00:00:00+03:00',
      '2027-01-21',
      null,
    );
    expect(rest.monthlyPrice!.toFixed(2)).toBe('58.00');
  });

  it('a payment worth less than a day of the new plan is gone', () => {
    const converted = convert(
      [
        span('gift', '2027-01-11', '2027-01-12', null),
        span('b', '2027-01-12', '2027-02-10'),
      ],
      '2027-01-11T00:00:00+03:00',
      '2027-01-14',
    );
    expect(converted.map(({ paymentId }) => paymentId)).toEqual(['b']);
  });

  it('nothing is left: nothing to convert', () => {
    expect(
      convert(
        [span('a', '2027-01-01', '2027-01-31')],
        '2027-02-11T00:00:00+03:00',
        '2027-02-21',
      ),
    ).toEqual([]);
  });
});

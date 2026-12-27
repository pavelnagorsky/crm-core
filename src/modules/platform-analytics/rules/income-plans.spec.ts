import { Prisma } from '@prisma/client';
import { incomePlans } from './income-plans.js';

const money = (amount: number, currency = 'BYN') => ({
  currency,
  amount: new Prisma.Decimal(amount),
});
const plan = (id: string, over: object = {}) => ({
  brandId: `${id}-${Math.random()}`,
  planId: id,
  planName: id.toUpperCase(),
  billingPeriod: 'MONTH' as const,
  monthly: money(69),
  ...over,
});

describe('incomePlans', () => {
  it('adds up each plan and the AI, currencies apart', () => {
    const lines = incomePlans(
      [
        plan('solo'),
        plan('team', { monthly: money(129) }),
        plan('team', { monthly: money(99.996), billingPeriod: 'YEAR' }),
        plan('team', { monthly: money(4000, 'RUB') }),
        plan('team', { monthly: null }),
      ],
      [{ brandId: 'x', billingPeriod: 'MONTH', monthly: money(39) }],
    );
    expect(lines.map(({ key, name }) => [key, name])).toEqual([
      ['team', 'TEAM'],
      ['solo', 'SOLO'],
      ['AI', null],
    ]);
    expect(lines[0]).toMatchObject({ paying: 4, yearly: 1 });
    expect(
      lines[0].monthlyIncome.map(({ currency, amount }) => [
        currency,
        amount.toNumber(),
      ]),
    ).toEqual([
      ['BYN', 229],
      ['RUB', 4000],
    ]);
  });

  it('has no AI until someone pays for it', () => {
    expect(incomePlans([], [])).toEqual([]);
  });
});

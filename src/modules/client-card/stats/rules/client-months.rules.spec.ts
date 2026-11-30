import { Prisma } from '@prisma/client';
import { ClientMoneyDocument } from '../interfaces/client-money-document.interface.js';
import { lastMonths, monthlyStats, zonedMonth } from './client-months.rules.js';

const dec = (value: string) => new Prisma.Decimal(value);

const document = (
  at: string,
  overrides: Partial<ClientMoneyDocument> = {},
): ClientMoneyDocument => ({
  isVisit: true,
  orderId: null,
  locationId: 'here',
  currency: 'BYN',
  at: new Date(at),
  services: dec('100'),
  products: dec('0'),
  discount: dec('0'),
  returns: dec('0'),
  returnedLines: 0,
  unpaid: dec('0'),
  ...overrides,
});

describe('lastMonths', () => {
  it('lists 12 months ending with the current one in the zone', () => {
    const months = lastMonths(new Date('2026-11-18T12:00:00Z'), 'UTC');
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2025-12');
    expect(months[11]).toBe('2026-11');
  });

  it('crosses the year', () => {
    expect(lastMonths(new Date('2026-02-10T12:00:00Z'), 'UTC', 3)).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });

  it('takes the current month in the zone, not in UTC', () => {
    const now = new Date('2026-11-30T22:30:00Z');
    expect(lastMonths(now, 'UTC', 1)).toEqual(['2026-11']);
    expect(lastMonths(now, 'Europe/Minsk', 1)).toEqual(['2026-12']);
  });
});

describe('zonedMonth', () => {
  it('puts the month boundary where the zone has it', () => {
    const instant = new Date('2026-10-31T21:30:00Z');
    expect(zonedMonth(instant, 'UTC')).toBe('2026-10');
    expect(zonedMonth(instant, 'Europe/Minsk')).toBe('2026-11');
  });
});

describe('monthlyStats', () => {
  const now = new Date('2026-11-18T12:00:00Z');

  it('gives 12 months with no money for a client without documents', () => {
    const months = monthlyStats([], now, 'UTC');
    expect(months).toHaveLength(12);
    expect(months.every((month) => month.visits === 0)).toBe(true);
    expect(months.every((month) => month.money.length === 0)).toBe(true);
  });

  it('counts visits and sums money by month, sales by their date', () => {
    const months = monthlyStats(
      [
        document('2026-11-02T10:00:00Z', { products: dec('20') }),
        document('2026-11-15T10:00:00Z'),
        document('2026-10-20T10:00:00Z'),
        document('2026-11-16T10:00:00Z', {
          isVisit: false,
          services: dec('0'),
          products: dec('35'),
        }),
      ],
      now,
      'UTC',
    );
    const [november, october] = [months[11], months[10]];
    expect(november).toMatchObject({ month: '2026-11', visits: 2 });
    expect(
      november.money.map((item) => [item.currency, item.amount.toString()]),
    ).toEqual([['BYN', '255']]);
    expect(october).toMatchObject({ month: '2026-10', visits: 1 });
  });

  it('cuts months in the requested zone', () => {
    const boundary = document('2026-10-31T21:30:00Z');
    const utc = monthlyStats([boundary], now, 'UTC');
    expect(utc[10].visits).toBe(1);
    const minsk = monthlyStats([boundary], now, 'Europe/Minsk');
    expect(minsk[10].visits).toBe(0);
    expect(minsk[11].visits).toBe(1);
  });

  it('ignores documents outside the window', () => {
    const months = monthlyStats(
      [document('2024-01-10T10:00:00Z'), document('2026-12-10T10:00:00Z')],
      now,
      'UTC',
    );
    expect(months.reduce((sum, month) => sum + month.visits, 0)).toBe(0);
  });

  it('keeps currencies apart inside a month', () => {
    const months = monthlyStats(
      [
        document('2026-11-02T10:00:00Z', { currency: 'EUR' }),
        document('2026-11-03T10:00:00Z'),
      ],
      now,
      'UTC',
    );
    expect(months[11].money.map((item) => item.currency)).toEqual([
      'BYN',
      'EUR',
    ]);
  });
});

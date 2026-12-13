import { LoyaltyPurchaseSource, Prisma } from '@prisma/client';
import { BonusPreviewRow } from '../interfaces/bonus-preview-row.interface.js';
import { previewPeriods, previewStats } from './bonus-preview.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

function row(overrides: Partial<BonusPreviewRow> = {}): BonusPreviewRow {
  return {
    source: LoyaltyPurchaseSource.BOOKING,
    occurredAt: new Date('2026-11-10T10:00:00Z'),
    servicesAmount: d('40'),
    prepaidAmount: d('0'),
    productsAmount: d('10'),
    spendAmount: d('50'),
    ...overrides,
  };
}

describe('previewPeriods', () => {
  it('takes full months of the brand zone, the current one out', () => {
    // 1 Dec 00:30 in Minsk is still 30 Nov in UTC.
    const periods = previewPeriods(new Date('2026-11-30T21:30:00Z'), 'Europe/Minsk');
    expect(periods.to.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    expect(periods.lastMonthFrom.toISOString()).toBe('2026-10-31T21:00:00.000Z');
    expect(periods.checkFrom.toISOString()).toBe('2026-08-31T21:00:00.000Z');
    expect(periods.lastMonth).toBe('2026-11');
  });

  it('crosses the year in January', () => {
    const periods = previewPeriods(new Date('2027-01-15T12:00:00Z'), 'UTC');
    expect(periods.lastMonth).toBe('2026-12');
    expect(periods.checkFrom.toISOString()).toBe('2026-10-01T00:00:00.000Z');
  });
});

describe('previewStats', () => {
  const periods = previewPeriods(new Date('2026-12-13T12:00:00Z'), 'UTC');

  it('is all null without purchases', () => {
    expect(previewStats([], periods, 0, 'BYN')).toEqual({
      currency: 'BYN',
      averageCheck: null,
      servicesShare: null,
      productsShare: null,
      lastMonth: null,
    });
  });

  it('splits money in proportion when certificates and bonuses paid a part', () => {
    const stats = previewStats(
      [
        // 47.50 + 30.00, 40.00 by certificate: money 37.50, share 0.4839.
        row({ servicesAmount: d('47.50'), productsAmount: d('30'), spendAmount: d('37.50') }),
        row({ servicesAmount: d('62.50'), productsAmount: d('0'), spendAmount: d('62.50') }),
      ],
      periods,
      3,
      'BYN',
    );
    expect(stats.averageCheck?.toFixed(2)).toBe('50.00');
    expect(stats.servicesShare).toBe(0.8548);
    expect(stats.productsShare).toBe(0.1452);
    expect(stats.lastMonth?.visitsCount).toBe(2);
    expect(stats.lastMonth?.servicesAmount.toFixed(2)).toBe('85.48');
    expect(stats.lastMonth?.productsAmount.toFixed(2)).toBe('14.52');
    expect(stats.lastMonth?.newClientsCount).toBe(3);
  });

  it('keeps sales out of the check and prepaid out of services', () => {
    const stats = previewStats(
      [
        row(),
        row({
          source: LoyaltyPurchaseSource.ORDER,
          servicesAmount: d('200'),
          prepaidAmount: d('200'),
          productsAmount: d('0'),
          spendAmount: d('200'),
        }),
        row({ occurredAt: new Date('2026-09-05T10:00:00Z'), spendAmount: d('20'), servicesAmount: d('20'), productsAmount: d('0') }),
      ],
      periods,
      0,
      'BYN',
    );
    expect(stats.averageCheck?.toFixed(2)).toBe('35.00');
    expect(stats.lastMonth?.visitsCount).toBe(1);
    expect(stats.lastMonth?.servicesAmount.toFixed(2)).toBe('40.00');
    expect(stats.lastMonth?.prepaidAmount.toFixed(2)).toBe('200.00');
  });
});

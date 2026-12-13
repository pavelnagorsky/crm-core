import { describe, expect, it } from 'vitest';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { LoyaltyReportData } from '../interfaces/loyalty-report-data.interface.js';
import { AnalyticsKpiFactory } from './analytics-kpi.factory.js';
import { DashboardBucketFactory } from './dashboard-bucket.factory.js';
import { LoyaltyReportFactory } from './loyalty-report.factory.js';

const money = (value: string) => MoneyUtils.decimal(value);
const movement = (sold: string, closing: string) => ({
  opening: money('0'),
  sold: money(sold),
  redeemed: money('10'),
  expired: money('0'),
  voided: money('0'),
  refunded: money('0'),
  refundedMoney: money('15'),
  closing: money(closing),
});

// Mondays: the weeks of 2026-11-02 and 2026-11-09, previous 2026-10-19 and 2026-10-26.
const day = (month: number, date: number) => new Date(Date.UTC(2026, month, date));

function data(over: Partial<LoyaltyReportData> = {}): LoyaltyReportData {
  return {
    range: {
      from: day(10, 2),
      to: day(10, 16),
      previousFrom: day(9, 19),
      previousTo: day(10, 2),
      granularity: SeriesGranularity.DAY,
      timezone: 'UTC',
      currency: 'BYN',
      compareWithPrevious: true,
      dataSince: new Date('2020-01-01T00:00:00.000Z'),
      previousHasData: true,
    },
    movement: movement('300', '290'),
    previousMovement: movement('200', '150'),
    redeemedHere: {
      certificate: { amount: money('40'), paymentsCount: 3 },
      abonement: { value: money('60'), visits: 5 },
    },
    previousRedeemedMoney: money('70'),
    stats: {
      certificates: {
        soldCount: 4,
        soldAmount: money('250'),
        popularNominal: { amount: money('50'), count: 3 },
      },
      abonements: {
        soldCount: 1,
        soldAmount: money('50'),
        popularTemplate: { name: '5 стрижек', count: 1 },
        visitsLeft: money('4'),
        clientsWithVisitsLeft: 1,
      },
    },
    weeks: [{ bucket: day(10, 9), sold: money('120'), redeemed: money('30') }],
    previousWeeks: [{ bucket: day(9, 26), sold: money('80'), redeemed: money('10') }],
    ...over,
  };
}

describe('LoyaltyReportFactory', () => {
  const buckets = new DashboardBucketFactory();
  const factory = new LoyaltyReportFactory(buckets, new AnalyticsKpiFactory(buckets));

  it('puts the weeks of the period in order and matches the previous ones by index', () => {
    const weeks = factory.weekly(data());
    expect(weeks.map((week) => [week.sold, week.redeemed])).toEqual([
      [0, 0],
      [120, 30],
    ]);
    expect(weeks.map((week) => week.previousSold)).toEqual([0, 80]);
    expect(weeks[0].from).toBe(day(10, 2).toISOString());
    expect(weeks[1].to).toBe(day(10, 16).toISOString());
  });

  it('leaves the previous week out when the comparison is off', () => {
    const weeks = factory.weekly(data({ previousMovement: null, previousRedeemedMoney: null, previousWeeks: null }));
    expect(weeks.every((week) => week.previousSold === null)).toBe(true);
  });

  it('compares the tiles with the previous period', () => {
    const tiles = factory.tiles(data());
    expect(tiles.redeemed.value).toBe(100);
    expect(tiles.redeemed.previous).toBe(70);
    expect(tiles.sold.value).toBe(300);
    expect(tiles.sold.previous).toBe(200);
    expect(tiles.sold.deltaPct).toBe(50);
    expect(tiles.expired.higherIsBetter).toBe(false);
    expect(tiles.soldCount).toEqual({ certificates: 4, abonements: 1 });
    expect(tiles.refunded).toBe('15.00');
    expect(tiles.redeemedCounts).toEqual({ payments: 3, visits: 5 });
  });

  it('has no previous figure without the comparison', () => {
    const tiles = factory.tiles(data({ previousMovement: null }));
    expect(tiles.sold.previous).toBeNull();
  });

  it('averages the nominal and shows the popular one against all sales', () => {
    const stats = factory.certificates(data());
    expect(stats.avgNominal).toBe(62.5);
    expect(stats.popularNominal).toEqual({ amount: 50, count: 3, of: 4 });
  });

  it('has no average nominal without sales', () => {
    const base = data();
    const stats = factory.certificates(
      data({
        stats: {
          ...base.stats,
          certificates: { soldCount: 0, soldAmount: money('0'), popularNominal: null },
        },
      }),
    );
    expect(stats.avgNominal).toBeNull();
    expect(stats.popularNominal).toBeNull();
  });
});

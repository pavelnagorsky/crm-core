import { SeriesGranularity } from '../../dashboard/enums/series-granularity.enum.js';
import { Prisma } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { LoyaltyAnalyticsService } from './loyalty-analytics.service.js';

const range = {
  locationId: 'loc-1',
  from: new Date('2026-12-01T00:00:00.000Z'),
  to: new Date('2026-12-08T00:00:00.000Z'),
};

function setup(...answers: unknown[][]) {
  const queryRaw = vi.fn();
  for (const answer of answers) queryRaw.mockResolvedValueOnce(answer);
  const db = { $queryRaw: queryRaw };
  return { service: new LoyaltyAnalyticsService(testDb(db)), queryRaw };
}

const sqlOf = (call: unknown[]) => {
  const query = call[0] as Prisma.Sql;
  return { text: query.strings.join('?'), values: query.values };
};

describe('LoyaltyAnalyticsService revenue', () => {
  it('adds abonement sales and takes off the money paid back at a void', async () => {
    const { service, queryRaw } = setup([
      { part: 'SALE', amount: '650.00' },
      { part: 'REDEEMED', amount: '40.00' },
      { part: 'VOID_REFUND', amount: '90.00' },
    ]);
    const revenue = await service.revenue(range);
    expect(revenue.toFixed(2)).toBe('520.00');
    const { text, values } = sqlOf(queryRaw.mock.calls[0]);
    expect(text).toContain('FROM "OrderItem" i');
    expect(values).toContain('ABONEMENT');
    expect(values).toContain('CONFIRMED');
    expect(values).toContain('VOID');
    expect(values).toEqual(expect.arrayContaining([['CERTIFICATE', 'ABONEMENT']].flat()));
  });

  it('reads abonement lines of the sales of this location only, by the moment of the line', async () => {
    const { service, queryRaw } = setup([]);
    await service.revenue(range);
    const { text, values } = sqlOf(queryRaw.mock.calls[0]);
    expect(text).toContain('sale."locationId" =');
    expect(text).toContain('i."occurredAt" >=');
    expect(values.filter((value) => value === 'loc-1').length).toBeGreaterThanOrEqual(4);
  });

  it('puts abonement sales into the buckets of the series', async () => {
    const { service } = setup([
      { bucket: new Date('2026-12-02T00:00:00.000Z'), part: 'SALE', amount: '450.00' },
      { bucket: new Date('2026-12-02T00:00:00.000Z'), part: 'VOID_REFUND', amount: '50.00' },
      { bucket: new Date('2026-12-03T00:00:00.000Z'), part: 'SALE', amount: '100.00' },
    ]);
    const series = await service.revenueSeries({
      ...range,
      granularity: SeriesGranularity.DAY,
      timezone: 'Europe/Minsk',
    });
    expect(series.map((row) => row.revenue.toFixed(2))).toEqual(['400.00', '100.00']);
  });
});

describe('LoyaltyAnalyticsService abonement movement', () => {
  it('counts the abonements sold at the location by value, visits as redeemed', async () => {
    const { service, queryRaw } = setup([
      { kind: 'ISSUE', before: '300.00', within: '450.00' },
      { kind: 'VISIT', before: '-60.00', within: '-90.00' },
      { kind: 'VISIT_REVERSAL', before: '0.00', within: '30.00' },
      { kind: 'WRITE_OFF', before: '0.00', within: '-30.00' },
      { kind: 'EXPIRE', before: '-40.00', within: '-20.00' },
      { kind: 'VOID', before: '0.00', within: '-100.00' },
    ], [{ closed: '60.00', money: '80.00' }]);
    const movement = await service.abonementMovement(range);
    expect(
      Object.fromEntries(
        Object.entries(movement).map(([key, value]) => [key, value.toFixed(2)]),
      ),
    ).toEqual({
      opening: '200.00', // 300 - 60 - 40
      sold: '450.00',
      redeemed: '90.00', // 90 - 30 + 30
      expired: '20.00',
      // 100 voided: 60 of it paid back (80 in money, more than the value left), 40 kept.
      voided: '40.00',
      refunded: '60.00',
      refundedMoney: '80.00',
      closing: '440.00', // 200 + 450 - 90 - 20 - 40 - 60
    });
    const { text, values } = sqlOf(queryRaw.mock.calls[0]);
    expect(text).toContain('e."value"');
    expect(values).toContain('ABONEMENT');
    expect(values).toContain('ACTIVE');
  });

  it('reads the amount column for certificates', async () => {
    const { service, queryRaw } = setup([], [{ closed: '0.00', money: '0.00' }]);
    await service.movement(range);
    const { text, values } = sqlOf(queryRaw.mock.calls[0]);
    expect(text).toContain('e."amount"');
    expect(values).toContain('CERTIFICATE');
  });
});

describe('LoyaltyAnalyticsService.abonementRedeemedHere', () => {
  it('sums the visits taken at the location, any abonement, with their value', async () => {
    const { service, queryRaw } = setup([{ value: '150.00', visits: '5' }]);
    const redeemed = await service.abonementRedeemedHere(range);
    expect(redeemed.value.toFixed(2)).toBe('150.00');
    expect(redeemed.visits).toBe(5);
    const { values } = sqlOf(queryRaw.mock.calls[0]);
    expect(values).toEqual(
      expect.arrayContaining(['loc-1', 'ABONEMENT', 'VISIT', 'VISIT_REVERSAL', 'WRITE_OFF']),
    );
  });

  it('is zero without lines', async () => {
    const { service } = setup([]);
    expect(await service.abonementRedeemedHere(range)).toMatchObject({ visits: 0 });
  });
});

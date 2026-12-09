import { FinanceSummaryService } from './finance-summary.service.js';

describe('FinanceSummaryService.summary', () => {
  it('returns payment totals for the requested local date range', async () => {
    const money = { marker: 'money' };
    const locations = {
      getLocale: vi.fn().mockResolvedValue({
        timezone: 'Europe/Minsk',
        currency: 'BYN',
      }),
    };
    const paymentsAggregates = {
      moneyTotals: vi.fn().mockResolvedValue(money),
    };
    const service = new FinanceSummaryService(
      locations as never,
      paymentsAggregates as never,
    );

    const summary = await service.summary('location-1', {
      from: '2026-11-01',
      to: '2026-11-07',
    });

    expect(summary).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-07',
      currency: 'BYN',
      timezone: 'Europe/Minsk',
      money,
    });
    expect(paymentsAggregates.moneyTotals).toHaveBeenCalledWith({
      locationId: 'location-1',
      from: new Date('2026-10-31T21:00:00.000Z'),
      to: new Date('2026-11-07T21:00:00.000Z'),
    });
  });
});

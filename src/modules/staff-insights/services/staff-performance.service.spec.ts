import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { StaffPerformanceService } from './staff-performance.service.js';

const d = MoneyUtils.decimal;

function setup() {
  const locations = {
    getLocale: vi
      .fn()
      .mockResolvedValue({ timezone: 'Europe/Minsk', currency: 'BYN' }),
  };
  const bookings = {
    staffPerformance: vi.fn().mockResolvedValue([
      {
        staffId: 'anna',
        visits: 10,
        clients: 8,
        repeatClients: 3,
        revenue: d('500.00'),
      },
      {
        staffId: 'olga',
        visits: 2,
        clients: 2,
        repeatClients: 0,
        revenue: d('80.00'),
      },
    ]),
  };
  const orders = {
    productSalesByStaff: vi.fn().mockResolvedValue([
      { staffId: 'anna', staffName: 'Анна', orderCount: 2, revenue: d('40.50') },
      { staffId: 'ivan', staffName: 'Иван', orderCount: 1, revenue: d('15.00') },
    ]),
    productRevenue: vi.fn().mockResolvedValue(d('70.50')),
  };
  const loyalty = { loyaltyRevenue: vi.fn().mockResolvedValue(d('-20.00')) };
  const service = new StaffPerformanceService(
    locations as never,
    bookings as never,
    orders as never,
    loyalty as never,
  );
  return { service, bookings, orders, loyalty };
}

describe('StaffPerformanceService', () => {
  it('adds the products a member sold to the services of the member', async () => {
    const { service } = setup();
    const result = await service.get('loc-1', {
      from: '2026-11-10',
      to: '2026-12-09',
      compare: false,
    });
    expect(result.currency).toBe('BYN');
    const anna = result.rows.find((row) => row.staffId === 'anna');
    expect(anna?.current.revenue.toFixed(2)).toBe('540.50');
    expect(anna?.current.repeatClientsPercent).toBe(38);
    expect(anna?.previous).toBeNull();
    const ivan = result.rows.find((row) => row.staffId === 'ivan');
    expect(ivan?.current).toEqual({
      revenue: d('15.00'),
      visits: 0,
      clients: 0,
      repeatClients: 0,
      repeatClientsPercent: 0,
    });
    expect(result.rows.map((row) => row.staffId).sort()).toEqual([
      'anna',
      'ivan',
      'olga',
    ]);
  });

  it('rows and the revenue without staff add up to the location revenue', async () => {
    const { service } = setup();
    const result = await service.get('loc-1', {
      from: '2026-11-10',
      to: '2026-12-09',
      compare: false,
    });
    const rows = result.rows.reduce(
      (sum, row) => sum.plus(row.current.revenue),
      d(0),
    );
    // services 580 + products 70.50 + loyalty -20 = 630.50
    expect(rows.plus(result.withoutStaffRevenue ?? 0).toFixed(2)).toBe(
      '630.50',
    );
    expect(result.withoutStaffRevenue?.toFixed(2)).toBe('-5.00');
  });

  it('returns the asked members only, zeros included, and no revenue without staff', async () => {
    const { service, bookings, orders, loyalty } = setup();
    const result = await service.get('loc-1', {
      from: '2026-11-10',
      to: '2026-12-09',
      staffIds: ['anna', 'kate'],
      compare: false,
    });
    expect(bookings.staffPerformance).toHaveBeenCalledWith(
      expect.objectContaining({ locationIds: ['loc-1'] }),
      ['anna', 'kate'],
    );
    expect(result.rows.map((row) => row.staffId)).toEqual(['anna', 'kate']);
    expect(result.rows[1].current.visits).toBe(0);
    expect(result.withoutStaffRevenue).toBeNull();
    expect(orders.productRevenue).not.toHaveBeenCalled();
    expect(loyalty.loyaltyRevenue).not.toHaveBeenCalled();
  });

  it('compares with the period of the same length right before, in the location days', async () => {
    const { service, bookings } = setup();
    const result = await service.get('loc-1', {
      from: '2026-11-10',
      to: '2026-12-09',
      staffIds: ['anna'],
      compare: true,
    });
    const ranges = bookings.staffPerformance.mock.calls.map(([range]) => range);
    // Minsk is UTC+3: the location day starts at 21:00 UTC the day before.
    expect(ranges[0].from.toISOString()).toBe('2026-11-09T21:00:00.000Z');
    expect(ranges[0].to.toISOString()).toBe('2026-12-09T21:00:00.000Z');
    expect(ranges[1].from.toISOString()).toBe('2026-10-10T21:00:00.000Z');
    expect(ranges[1].to.toISOString()).toBe('2026-11-09T21:00:00.000Z');
    expect(result.rows[0].previous?.visits).toBe(10);
  });
});
